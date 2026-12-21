/**
 * The compile of a project's entry past its analysis: the classes it uses, its
 * fonts resolved, its stylesheet rendered. Every entry compile runs it through
 * {@link compileEntry}, so they differ only in how they collect classes.
 */

import type { Diagnostic } from "../diagnostics.js";
import { stripRIDirectives } from "../directives/strip.js";
import type { Authored } from "../engine/index.js";
import { resolveGoogleFonts } from "../fonts/google/index.js";
import type { Stylesheet } from "../project/stylesheet.js";
import type { Report } from "../report.js";
import type { DiagnosticSink } from "../sink.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { analyzeEntry, type EntryAnalysis } from "./analyze.js";
import { effectiveThemeOf, type FontResolver, startFonts } from "./fonts.js";
import type { Section } from "./layers.js";
import {
	type PrintedStylesheet,
	printed,
	type RenderInput,
	renderInto,
	settleRender,
} from "./render.js";
import { staged } from "./stages.js";

/** A project's compiled stylesheet, and what compiling it read and said. */
export interface CompileProjectResult extends PrintedStylesheet {
	classNames: string[];
	theme: ResolvedTheme;
	/**
	 * Everything the analysis and the compile found, in order, each once:
	 * `sink.diagnostics` itself, read here and written only through `sink`.
	 */
	readonly diagnostics: readonly Diagnostic[];
	/**
	 * Where a surface reports what it finds after the compile — the analysis's
	 * own sink, so a later diagnostic is deduplicated against the compile's and
	 * silenced by the entry's `ri-disable` like any other.
	 */
	sink: DiagnosticSink;
}

/**
 * An entry's compile as the engine keeps it: the result its public caller gets,
 * and the generated sections each with its kind, whose texts are
 * `compiled.sections`.
 */
export interface CompiledEntry {
	readonly compiled: CompileProjectResult;
	readonly kinded: readonly Section[];
}

/** The classes a compile collects before it finishes, and which of them were written by hand. */
export interface CollectedClasses {
	readonly classes: Iterable<string>;
	readonly authored: Authored;
}

/** What a caller decides about its entry's compile, each left out for its default. */
export interface EntryChoices extends Pick<Partial<RenderInput>, "label" | "processCssFunctions"> {
	/** Turns the theme's font slots into the ones the build emits; the Google resolver unless given. */
	readonly resolveFonts?: FontResolver;
}

/**
 * Compile the entry `sheet` as `choices` say: named by its path unless the caller
 * names it, and its fonts resolved through `resolveGoogleFonts` unless the caller
 * hands in a resolver. That resolver narrows a Google slot's weights to what the
 * provider serves, under one fetch deadline (and honours
 * `RI_OFFLINE` / `RI_FETCH_FONTS`), so a headless caller is not left with the
 * "100 900" defaults.
 *
 * Analyzed through the single-entry memo (`analyzeEntry`, kept), its fonts started,
 * its classes collected by `collectClasses` — which reports what it finds to the
 * report it is handed — and the stylesheet rendered: its own `@apply` classes
 * with the rest. Every warning reaches the analysis's sink, after the
 * analysis's own, in the entry's order (COMPILE_ORDER, compile/stages.ts):
 * `collectClasses`'s, the fonts', then the render's, as they reach a build,
 * though the fonts resolve while the classes are collected.
 */
export async function compileEntry(
	sheet: Stylesheet,
	choices: EntryChoices,
	collectClasses: (
		analysis: EntryAnalysis,
		report: Report,
	) => CollectedClasses | Promise<CollectedClasses>,
): Promise<CompiledEntry> {
	const analysis = analyzeEntry(sheet, { kept: true });
	const { sink } = analysis;
	const stages = staged("entry");
	// Its only input is the pre-scan theme, so it runs while the classes are
	// collected.
	const fonts = startFonts(
		analysis.theme,
		choices.resolveFonts ?? resolveGoogleFonts,
		stages.at("fonts"),
	);
	const { classes, authored } = await collectClasses(analysis, stages.at("classes"));
	const theme = effectiveThemeOf(analysis.theme, await fonts);

	// The render is the pipeline's core, and the editor's whole stylesheet: it
	// reads the user's own CSS, stripped of the directives, for the classes its
	// `@apply` names too. What it says reaches the analysis's sink, so a
	// `--theme()` the user CSS cannot resolve is said once and silenced by the
	// entry's `ri-disable` like every other warning.
	const input = settleRender({
		label: choices.label ?? sheet.path,
		processCssFunctions: choices.processCssFunctions,
		authored,
		userCSS: stripRIDirectives(analysis.inlined.css),
	});
	const rendered = renderInto(theme, classes, input, stages.at("render"));
	stages.sayTo(sink);

	const compiled: CompileProjectResult = {
		...printed(rendered),
		classNames: [...rendered.classNames],
		theme,
		diagnostics: sink.diagnostics,
		sink,
	};
	return { compiled, kinded: rendered.sections };
}
