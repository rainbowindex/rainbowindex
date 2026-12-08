/**
 * Theme-only project analysis — the cheap front half of a compile: an entry's
 * directives, the theme they resolve to, and the sink every later stage reports
 * through. One way in, {@link analyzeEntry}, read afresh or kept; a kept text
 * keeps one theme object however it is asked for.
 *
 * A leaf module (no assembly/font machinery in the import graph), so an
 * IO-free consumer can turn a CSS input string into a ResolvedTheme without
 * dragging Node-only code along.
 */

import { resolveDirectives } from "../directives/resolver.js";
import { extractDirectives } from "../directives/extract.js";
import type { ParsedDirective } from "../directives/foundation.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { Diagnostic } from "../diagnostics.js";
import { BoundedMap } from "../memo.js";
import { DiagnosticSink } from "../sink.js";
import { readSuppression } from "../directives/suppress.js";
import { inertReferences } from "./inert-reference.js";
import type { InlineImportsResult } from "../project/imports.js";
import { type Stylesheet, stylesheetOf } from "../project/stylesheet.js";
import { ANALYSIS_ORDER, staged } from "./stages.js";

/** A stylesheet's directives, the theme they resolve to, and the sink every later stage reports through. */
export interface ThemeAnalysis {
	directives: ParsedDirective[];
	theme: ResolvedTheme;
	/**
	 * Where every stage after the analysis — fonts, `@apply`, the scan, the
	 * compile, the surface's own passes — reports, so a diagnostic the analysis
	 * gave is not given twice and a code the author hid stays hidden wherever it
	 * is raised. `sink.diagnostics` is everything so far, the analysis's own
	 * first, each with a [start, end) `span` into the CSS input when the emitter
	 * knew one: directive-parse problems point at the offending at-rule,
	 * resolver problems at the directive whose body produced them.
	 */
	readonly sink: DiagnosticSink;
}

/**
 * {@link analyzeProjectCSS}'s answer: the analysis, and what it said, read off
 * its sink when it finished. A later stage reporting through `sink` grows the
 * sink's list and never this one.
 */
export interface ProjectAnalysis extends ThemeAnalysis {
	diagnostics: Diagnostic[];
}

/**
 * Single-entry analysis memo — watch/HMR rebuilds triggered by source edits
 * re-enter with byte-identical CSS, and re-analyzing would mint a fresh theme
 * object each build. A bounded map of one entry (memo.ts), so the last entry
 * hits and a different one replaces it.
 *
 * **Theme identity is the contract every cache downstream rests on.** A
 * resolved theme is never mutated after it is built, and the same CSS text
 * gets the same theme object back for as long as this memo holds it. So the
 * per-class compile memo, the variant memo, the custom-utility and
 * custom-variant maps, the merge snapshot and the effective-theme memo under
 * font resolution are all keyed by the theme object, weakly (`weakMemo` in
 * memo.ts): a hit is a pure function of the theme it is keyed by, and dropping
 * a theme drops everything computed for it. A caller that builds a theme by
 * hand and mutates it breaks that contract, and every one of those caches with
 * it — which is why the resolver freezes what it returns.
 *
 * The theme and directives keep their identity across hits; the sink is the
 * caller's to grow, so each call gets its own copy. Every repeat compile reads
 * through this (`analyzeEntry(sheet, { kept: true })`), and so does the theme a
 * referencing stylesheet compiles against ({@link referencedThemeOf}), so one
 * text has one theme however it is asked for.
 */
function keptThemeAnalysis(css: string): ThemeAnalysis {
	const cached = keptAnalysis(css, SHELVES.entry);
	return { ...cached, sink: cached.sink.clone() };
}

/**
 * The theme of a referenced text (compile/reference-theme.ts): the analysis
 * memo's object, so a module that references the entry compiles against the
 * entry's own theme. `@apply` keys its per-class resolution cache on the theme
 * object (integrations/postcss/apply.ts), as do the custom utility and variant
 * maps, so a second theme per text would leave all three cold twice over.
 */
export function referencedThemeOf(css: string): ResolvedTheme {
	return keptAnalysis(css, SHELVES.referenced).theme;
}

/**
 * How many referenced texts are kept. Two per CSS entry: the theme a file
 * references, and the entry RI-1618 compares it against when the two are not the
 * same file. Past the cap the shelf empties (memo.ts), and a project with more
 * entries pays one cold parse per module now and then.
 */
const MAX_REFERENCED_THEMES = 8;

/**
 * Where analyses are kept: the entry's last, and the texts modules reference.
 * Two shelves so neither evicts the other — a project's modules compile between
 * its entry's rebuilds — asked as one, so a text is analyzed once, and has one
 * theme, whichever asked for it first.
 */
const SHELVES = {
	entry: new BoundedMap<string, ThemeAnalysis>(1),
	referenced: new BoundedMap<string, ThemeAnalysis>(MAX_REFERENCED_THEMES),
} as const;

function keptAnalysis(css: string, shelf: BoundedMap<string, ThemeAnalysis>): ThemeAnalysis {
	return (
		SHELVES.entry.get(css) ?? SHELVES.referenced.get(css) ?? shelf.getOrCreate(css, analyzeTheme)
	);
}

/** An entry's analysis, and the stylesheet it was read out of. */
export interface EntryAnalysis extends ThemeAnalysis {
	/** The entry the analysis read: its own text, and how its `@import`s resolve. */
	readonly sheet: Stylesheet;
	/** The entry with its `@import`s inlined: what the analysis read, and the files it read to do it (`sheet.inlined`). */
	readonly inlined: InlineImportsResult;
}

/** How {@link analyzeEntry} analyzes. */
export interface AnalyzeOptions {
	/**
	 * Through the single-entry memo ({@link keptThemeAnalysis}), so a text a
	 * repeat compile re-enters with gets the same theme object back; afresh
	 * otherwise, for a caller that keeps no module state of its own.
	 */
	readonly kept?: boolean;
}

/**
 * The entry `sheet`, analyzed, with what reading its `@import`s raised —
 * RI-1041 to RI-1044 — merged into the analysis the way every later stage
 * merges into it: after the analysis's own, deduplicated, within the warning
 * budget, and dropped where a `ri-disable` names the code.
 *
 * What is read is the sheet's: its `@import`s inlined once, through the
 * resolver it was read with, whoever read it first — the kind decision, the
 * project model, or this. A diagnostic about an `@import` carries no span,
 * because the analysis read the text the import was already replaced in.
 */
export function analyzeEntry(sheet: Stylesheet, { kept }: AnalyzeOptions = {}): EntryAnalysis {
	const { inlined } = sheet;
	const analysis = (kept ? keptThemeAnalysis : analyzeTheme)(inlined.css);
	for (const found of inlined.diagnostics) analysis.sink.report(found);
	return { ...analysis, sheet, inlined };
}

/**
 * `css` analyzed afresh, and what the analysis said: the editor entry's
 * reading of a text with no `@import`s to follow.
 */
export function analyzeProjectCSS(css: string): ProjectAnalysis {
	const { directives, theme, sink } = analyzeEntry(stylesheetOf(css, undefined, null));
	return { directives, theme, sink, diagnostics: [...sink.diagnostics] };
}

function analyzeTheme(css: string): ThemeAnalysis {
	// Said in ANALYSIS_ORDER (stages.ts) once the sink exists, which needs the
	// `ri-disable` comments, which need the directives' spans.
	const stages = staged(ANALYSIS_ORDER);
	const directives = extractDirectives(css, stages.at("parser"));
	// The resolver's warnings, each with its entry's span, which a
	// `ri-disable-next-line` inside the body is matched against, or else its
	// directive's (resolver.ts).
	const theme = resolveDirectives(directives, stages.at("resolver"));
	const { suppression, problems } = readSuppression(
		css,
		directives.map((directive) => directive.span),
	);
	// The parser's and RI-1617 carry the span of what each is about; the comment
	// readers' (RI-1040) carry none, because a comment is not an at-rule. Each is
	// deduplicated against everything before it and held to the budget.
	const references = stages.at("references");
	for (const found of inertReferences(css)) references.report(found);
	const comments = stages.at("comments");
	for (const problem of problems) comments.report(problem);

	// One sink, which every warning goes through: it applies the `ri-disable`
	// comments, and its diagnostics are the analysis's.
	const sink = new DiagnosticSink(suppression);
	stages.sayTo(sink);
	return { directives, theme, sink };
}
