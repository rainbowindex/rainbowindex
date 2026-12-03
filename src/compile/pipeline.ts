/**
 * The compile of a project's entry past its analysis: the classes it uses, its
 * fonts resolved (compile/fonts.ts), its stylesheet rendered.
 *
 * Both entry compiles run it — `compileProject` (compile/index.ts), over the
 * classes a caller hands in, and `compileScannedProject` (compile/scan.ts), over
 * a scan of the filesystem — through {@link compileEntry}, so they differ in how
 * they collect classes.
 */

import type { Diagnostic } from "../diagnostics.js";
import { stripRIDirectives } from "../directives/strip.js";
import type { Authored } from "../engine/index.js";
import { resolveGoogleFonts } from "../fonts/google/index.js";
import type { Stylesheet } from "../project/stylesheet.js";
import type { Report } from "../report.js";
import type { DiagnosticSink } from "../sink.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { analyzeEntryMemo, type EntryAnalysis } from "./analyze.js";
import { effectiveThemeOf, startFonts } from "./fonts.js";
import { renderInto } from "./render.js";

/**
 * Turns the theme's font slots into the ones the build emits. A diagnostic
 * reported to `report` joins the build's own, so `ri-disable` and every
 * surface's reporting reach it: the public `resolveFonts` callback, and the
 * Google resolver, which is one.
 */
export type FontResolver = (
	fonts: ResolvedTheme["fonts"],
	report: Report,
) => Promise<ResolvedTheme["fonts"]> | ResolvedTheme["fonts"];

/**
 * A theme's fonts as the build emits them, and what resolving them reported —
 * heard while the compile collected its classes, and said by its finish, before
 * the render's.
 */
export interface ResolvedFonts {
	readonly fonts: ResolvedTheme["fonts"];
	readonly diagnostics: readonly Diagnostic[];
}

/** A project's compiled stylesheet, and what compiling it read and said. */
export interface CompileProjectResult {
	/** The whole stylesheet: `sections`, then `userCSS`. */
	css: string;
	/** Generated output only — user CSS is carried separately in `userCSS`. */
	sections: string[];
	/** The user's own CSS (RI directives stripped), appended after `sections` in `css`. */
	userCSS: string;
	classNames: string[];
	theme: ResolvedTheme;
	/**
	 * Everything the analysis and the compile found, in order, each once:
	 * `sink.diagnostics`, read here and written only through `sink`.
	 */
	readonly diagnostics: readonly Diagnostic[];
	/**
	 * Where a surface reports what it finds after the compile — the analysis's
	 * own sink, so a later diagnostic is deduplicated against the compile's and
	 * silenced by the entry's `ri-disable` like any other.
	 */
	sink: DiagnosticSink;
}

/** The classes a compile collects before it finishes, and which of them were written by hand. */
export interface CollectedClasses {
	readonly classes: Iterable<string>;
	readonly authored: Authored;
}

/** What a caller decides about its entry's compile, each left out for its default. */
export interface EntryChoices {
	/** What the entry's diagnostics call it, where that is not its path. */
	readonly label?: string;
	/** Turns the theme's font slots into the ones the build emits; the Google resolver unless given. */
	readonly resolveFonts?: FontResolver;
	/** Whether to compile the CSS functions in the user CSS; on unless `false`. */
	readonly processCssFunctions?: boolean;
}

/**
 * Compile the entry `sheet` as `choices` say: named by its path unless the caller
 * names it, and its fonts resolved through `resolveGoogleFonts` unless the caller
 * hands in a resolver. That resolver narrows a Google slot's weights to what the
 * provider serves, under one fetch deadline (and honours
 * `RI_OFFLINE` / `RI_FETCH_FONTS`), so a headless caller is not left with the
 * "100 900" defaults.
 *
 * Analyzed through the single-entry memo (`analyzeEntryMemo`), its fonts started,
 * its classes collected by `collectClasses` — which reports what it finds to the
 * analysis's sink — and the stylesheet finished, which says the fonts' and then
 * the render's: so the font warnings follow `collectClasses`'s, as they reach a
 * build.
 */
export async function compileEntry(
	sheet: Stylesheet,
	choices: EntryChoices,
	collectClasses: (analysis: EntryAnalysis) => CollectedClasses | Promise<CollectedClasses>,
): Promise<CompileProjectResult> {
	const analysis = analyzeEntryMemo(sheet);
	// Its only input is the pre-scan theme, so it runs while the classes are
	// collected.
	const fonts = startFonts(analysis.theme, choices.resolveFonts ?? resolveGoogleFonts);
	const collected = await collectClasses(analysis);
	return finishCompilation(analysis, collected, await fonts, {
		label: choices.label ?? sheet.path,
		processCssFunctions: choices.processCssFunctions !== false,
	});
}

/**
 * Finish an entry's compile from its analysis, its classes and its resolved
 * fonts: the stylesheet rendered, its own `@apply` classes with the rest
 * (compile/render.ts). Every warning goes to the analysis's sink, after the
 * analysis's own and whatever the caller collected the classes with: the
 * fonts', then the render's, in the order they run.
 * {@link compileEntry} is its caller.
 */
function finishCompilation(
	analysis: EntryAnalysis,
	{ classes, authored }: CollectedClasses,
	fonts: ResolvedFonts,
	choices: { readonly label: string | undefined; readonly processCssFunctions: boolean },
): CompileProjectResult {
	const { sink } = analysis;
	for (const found of fonts.diagnostics) sink.report(found);
	const theme = effectiveThemeOf(analysis.theme, fonts.fonts);

	// The render is the pipeline's core, and the editor's whole stylesheet: it
	// reads the user's own CSS, stripped of the directives, for the classes its
	// `@apply` names too. What it says goes through the analysis's sink, so a
	// `--theme()` the user CSS cannot resolve is said once and silenced by the
	// entry's `ri-disable` like every other warning.
	const rendered = renderInto(
		theme,
		classes,
		{ authored, userCSS: stripRIDirectives(analysis.inlined.css), ...choices },
		sink,
	);

	return {
		css: rendered.css,
		sections: rendered.sections,
		userCSS: rendered.userCSS,
		classNames: [...rendered.classNames],
		theme,
		diagnostics: sink.diagnostics,
		sink,
	};
}
