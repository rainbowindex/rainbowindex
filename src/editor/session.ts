/**
 * Editor session — the façade that ties the editor toolkit together.
 *
 * An editor host holds one session per workspace, calls `setCss()` whenever
 * the project's CSS entry changes, `invalidate()` when a file that entry
 * imports changes, and everything else per keystroke. The session holds the
 * analysis of its entry, and everything else — the class inspector, the
 * enumeration, token introspection, the merge snapshot, what the class checks
 * read — is a function of that analysis or of the theme it read, held per object
 * (`weakMemo`, memo.ts), so forgetting the analysis forgets all of it and callers
 * never juggle cache keys themselves. What it hands back is shared by every
 * session reading the same theme object: treat it as read-only.
 *
 * Pure computation, no IO: the host reads the CSS file — `lookUpEntry` finds
 * it with the host's own file access (project/entry-lookup.ts) — and passes
 * text.
 */

import { analyzeEntry, type EntryAnalysis } from "../compile/analyze.js";
import {
	type RenderedStylesheet,
	type RenderStylesheetOptions,
	renderStylesheet,
} from "../compile/render.js";
import { styledClassNames } from "./styled-classes.js";
import type { Diagnostic } from "../diagnostics.js";
import { stripRIDirectives } from "../directives/strip.js";
import {
	type ClassInspector,
	classEnumerationOf,
	createClassInspector,
} from "../engine/inspector.js";
import { createThemeSnapshot } from "../engine/theme-snapshot.js";
import { weakMemo } from "../memo.js";
import { analyzeMerge, type MergeAnalysis } from "../merge/analyze.js";
import type { CompilationSnapshot } from "../merge/snapshot.js";
import type { ImportResolver } from "../project/resolver.js";
import { stylesheetOf } from "../project/stylesheet.js";
import { authoredCandidates } from "../scanner/candidates.js";
import type { ClassCandidate } from "../scanner/sinks.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { type ColorSwatch, resolveColorSwatch } from "../theme/color/swatch.js";
import { listThemeTokens, type ThemeTokens } from "./tokens.js";
import type { ClassEnumeration } from "../utilities/enumerate.js";
import {
	type ClassCheckOptions,
	type ClassConflict,
	type ClassConflictOptions,
	type ClassJudge,
	type ClassProblem,
	classConflictsOf,
	classProblemsOf,
} from "./class-checks.js";
import { compareClassesUnder } from "./sort.js";

/** Render-ready token namespaces, once per theme object. */
const tokensOf = weakMemo(listThemeTokens);

/** `analyzeMerge` under `theme`'s snapshot, which is kept per theme: the session's, and its class checks'. */
function mergeUnder(theme: ResolvedTheme, classes: readonly string[]): MergeAnalysis {
	return analyzeMerge(classes, createThemeSnapshot(theme));
}

export interface EditorSession {
	/** The CSS input the session is currently analyzing. */
	readonly css: string;
	/**
	 * Swap the CSS input; all theme-derived caches invalidate together. A no-op
	 * when the text is unchanged, unless `reread` says the entry is to be read
	 * again anyway — {@link invalidate} in the same call, for a host that learnt
	 * the entry or what it imports changed and holds the text it has now.
	 */
	setCss(css: string, options?: SetCssOptions): void;
	/**
	 * Drop every theme-derived cache and read the entry again, text unchanged.
	 *
	 * What a host calls when a file the entry `@import`s changed: the entry's
	 * own text is byte-identical, so `setCss()` short-circuits on it, and the
	 * resolver is the only way back to the new token file. Everything
	 * `setCss()` invalidates this invalidates, and the session keeps its
	 * identity — `cssPath`, and so what a relative specifier resolves
	 * against, is fixed for the life of a session.
	 */
	invalidate(): void;
	readonly theme: ResolvedTheme;
	/**
	 * Positioned diagnostics for the CSS input (see ProjectAnalysis), after the
	 * ones the host handed over (`diagnostics` in the options). One list per
	 * analysis, so a host comparing it by identity sees a new one only when the
	 * theme was read again.
	 */
	readonly diagnostics: readonly Diagnostic[];
	/** Single-class validation/explanation, cached per theme. */
	readonly inspector: ClassInspector;
	/** The finite completion universe + templates, cached per theme. */
	enumerate(): ClassEnumeration;
	/** Render-ready token namespaces, cached per theme. */
	tokens(): ThemeTokens;
	/** The merge snapshot for this theme, cached: what `createRi()` binds to. */
	snapshot(): CompilationSnapshot;
	/** analyzeMerge bound to this theme's snapshot. */
	analyzeMerge(classes: readonly string[]): MergeAnalysis;
	/**
	 * The classes an author wrote in `content` — the file at `path`, whose
	 * extension picks the extractor — that compile to nothing under this
	 * session's theme and that no rule of the project's own CSS styles: the
	 * answer `rainbowindex/no-unknown-class` prints, with its words and its
	 * fix (editor/class-checks.ts). The candidates are `authoredCandidates`':
	 * one per place, in an author's class position.
	 */
	classProblems(content: string, path?: string, options?: ClassCheckOptions): ClassProblem[];
	/**
	 * The classes in `content` that a later class of the same class list
	 * overrides: the answer `rainbowindex/no-conflicting-classes` prints, over
	 * the same candidates as {@link classProblems}, each list the one the
	 * scanner read it from.
	 */
	classConflicts(content: string, path?: string, options?: ClassConflictOptions): ClassConflict[];
	/**
	 * Files pulled in by `@import`, in first-visit order, or empty when no
	 * resolver was supplied. A host watches these: editing an imported token
	 * file is `invalidate()`, just as editing the entry is `setCss()`.
	 */
	readonly importedFiles: readonly string[];
	/** Light/dark swatch for a theme color (+ stop), or null. */
	swatch(name: string, stop?: number): ColorSwatch | null;
	/**
	 * Compile `classNames` against this session's theme and assemble the
	 * stylesheet, the way a build would.
	 *
	 * `userCSS` defaults to this session's own CSS entry with the directives
	 * stripped — imports already inlined — so `session.render(classes)` on its
	 * own reproduces the project's sheet. Pass `userCSS: ""` for the generated
	 * output alone. What a pure render leaves out — font resolution and
	 * `@apply` expansion — is compile/render.ts's to say. Its diagnostics are a
	 * list of their own, silenced by the entry's `ri-disable` comments as the
	 * build's are.
	 */
	render(classNames: Iterable<string>, options?: RenderStylesheetOptions): RenderedStylesheet;
	/**
	 * Order a class list the way the generated stylesheet orders its rules:
	 * classes the compiler emits no rule for first, as written, then emission
	 * order, duplicates kept — {@link compareClasses}' order (editor/sort.ts).
	 * Do not sort a list that reaches `ri()`, which is right-most-wins.
	 */
	sortClasses(classNames: readonly string[]): string[];
	/**
	 * Negative when `a`'s rule emits before `b`'s, positive after, 0 when
	 * nothing orders them — a class with no rule before every class with one.
	 * The one published form of the order; bound to the session, so it can be
	 * handed to `Array#sort` as it is.
	 */
	compareClasses(a: string, b: string): number;
}

/** How {@link EditorSession.setCss} swaps the input. */
export interface SetCssOptions {
	/** Read the entry again even when the text is unchanged: what {@link EditorSession.invalidate} does. */
	readonly reread?: boolean;
}

/** What a session is opened on. */
export interface EditorSessionOptions {
	css?: string;
	/**
	 * Turns an `@import` specifier into text, so directives in imported
	 * files reach the theme. Synchronous by design: the host already has
	 * its open documents in memory, and this entry does no IO of its own.
	 * Without one, imports pass through and their directives stay unread.
	 */
	resolveImport?: ImportResolver;
	/** Identity of the CSS entry — the base for relative specifiers. */
	cssPath?: string;
	/**
	 * Diagnostics about the entry that no line of its text produces — what
	 * the host's entry lookup found (RI-1620, a candidate passed over), or
	 * why the entry the project names cannot be used (RI-1613, RI-1605) —
	 * listed first, ahead of every analysis's own.
	 */
	diagnostics?: readonly Diagnostic[];
}

/** A session over the CSS entry `options` names, read through the host's resolver. */
export function createEditorSession(options: EditorSessionOptions = {}): EditorSession {
	let css = options.css ?? "";
	const imports = options.resolveImport ?? null;
	const given = options.diagnostics ?? [];
	let analysis: EntryAnalysis | null = null;
	/** The last text the class checks were asked about, and its authored candidates: both checks of one file read it once. */
	let authored: { content: string; path?: string; candidates: ClassCandidate[] } | null = null;

	const ensureAnalysis = (): EntryAnalysis => {
		// Import problems are diagnostics like any other, merged the way every
		// surface merges them — a `ri-disable` naming one silences it here as it
		// does in the build — so a host can show a broken `@import` instead of
		// failing silently.
		analysis ??= analyzeEntry(stylesheetOf(css, options.cssPath, imports));
		return analysis;
	};
	const theme = (): ResolvedTheme => ensureAnalysis().theme;
	// The analysis's sink holds what the analysis said: the session's render
	// reports to a fresh copy of it, never to it.
	const diagnosticsOf = weakMemo((entry: EntryAnalysis): readonly Diagnostic[] =>
		given.length === 0 ? entry.sink.diagnostics : [...given, ...entry.sink.diagnostics],
	);
	/**
	 * What the class checks read of an analysis's theme: the session's own
	 * per-theme answers ({@link mergeUnder}), and the class names the project's
	 * own rules style — in the entry and in every file it imports, each file's own
	 * text as the analysis read it, before any of it was inlined.
	 */
	const judgeOf = weakMemo((entry: EntryAnalysis): ClassJudge => {
		const texts = [entry.sheet.text, ...entry.inlined.resolved.map((file) => file.content)];
		return {
			inspector: createClassInspector(entry.theme),
			styledClasses: styledClassNames(stripRIDirectives(texts.join("\n"))),
			analyzeMerge: (classes) => mergeUnder(entry.theme, classes),
		};
	});
	const authoredIn = (content: string, path: string | undefined): ClassCandidate[] => {
		if (authored === null || authored.content !== content || authored.path !== path) {
			authored = { content, path, candidates: authoredCandidates({ content, path }) };
		}
		return authored.candidates;
	};
	/** Everything derived from the analysis or its theme is keyed by it, so it goes with the analysis. */
	const invalidate = (): void => {
		analysis = null;
	};

	return {
		get css() {
			return css;
		},
		setCss(next: string, setOptions: SetCssOptions = {}): void {
			if (next === css && setOptions.reread !== true) return;
			css = next;
			invalidate();
		},
		invalidate,
		get theme() {
			return theme();
		},
		get diagnostics() {
			return diagnosticsOf(ensureAnalysis());
		},
		get inspector() {
			return createClassInspector(theme());
		},
		enumerate(): ClassEnumeration {
			return classEnumerationOf(theme());
		},
		tokens(): ThemeTokens {
			return tokensOf(theme());
		},
		snapshot: () => createThemeSnapshot(theme()),
		analyzeMerge(classes: readonly string[]): MergeAnalysis {
			return mergeUnder(theme(), classes);
		},
		get importedFiles() {
			return ensureAnalysis().inlined.files;
		},
		classProblems(content, path, checkOptions = {}) {
			return classProblemsOf(
				content,
				authoredIn(content, path),
				judgeOf(ensureAnalysis()),
				checkOptions,
			);
		},
		classConflicts(content, path, checkOptions = {}) {
			return classConflictsOf(authoredIn(content, path), judgeOf(ensureAnalysis()), checkOptions);
		},
		swatch(name: string, stop?: number): ColorSwatch | null {
			return resolveColorSwatch(theme(), name, stop);
		},
		sortClasses(classNames: readonly string[]): string[] {
			return [...classNames].sort(compareClassesUnder(theme()));
		},
		compareClasses(a: string, b: string): number {
			return compareClassesUnder(theme())(a, b);
		},
		render(
			classNames: Iterable<string>,
			renderOptions: RenderStylesheetOptions = {},
		): RenderedStylesheet {
			const entry = ensureAnalysis();
			return renderStylesheet(
				entry.theme,
				classNames,
				{
					...renderOptions,
					// The entry with its `@import`s inlined — what the theme was read
					// from, and so the project's own CSS.
					userCSS: renderOptions.userCSS ?? stripRIDirectives(entry.inlined.css),
				},
				entry.sink.fresh(),
			);
		},
	};
}
