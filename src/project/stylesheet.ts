/**
 * One stylesheet as `project/` reads it: where it is, its text, its `@import`s
 * inlined, and what those reached. The kind decision (entry-kind.ts), the entry
 * lookup (entry-lookup.ts), the project model (project.ts), the PostCSS pass and
 * every compile of an entry (compile/pipeline.ts) hand this shape along. It is
 * read one of two ways: whole now ({@link wholeStylesheet}), as a lookup reads
 * what a project keeps, or on first use ({@link stylesheetOf}), as a pass reads
 * a text most of whose questions need no `@import`. Which stylesheets one span
 * of reading shares is its session's (read-session.ts). IO-free: the caller
 * passes the resolver.
 */

import {
	consumesTheme,
	hasEntryActivation,
	hasRIImportActivation,
	readReferenceTargets,
} from "../directives/activation.js";
import { hasOwnCSSRules } from "../directives/strip.js";
import {
	type InlineImportsResult,
	inlineDirectiveImports,
	nothingInlined,
	type UnreadImport,
} from "./imports.js";
import type { ImportResolver } from "./resolver.js";

/**
 * Whether an explicit `@reference` settles what kind of stylesheet this is,
 * against whatever else it declares.
 *
 * `@reference` exists to answer exactly one question — which theme this file
 * expands its classes against — and Tailwind's own component pattern writes it
 * beside a local `@utility` or `@custom`:
 *
 * ```css
 * @reference "../app.css";
 * @utility local-pad { padding: 3rem; }
 * .x { @apply local-pad bg-brand-500; }
 * ```
 *
 * Read by `hasEntryActivation` (directives/activation.ts) alone that file is an entry, and compiling
 * it as one is the defect `@reference` was introduced to remove: a second
 * `:root`, a second preflight and the project's own roles unknown, all landing
 * after the entry's output in the bundle. So the at-rule wins the question, on
 * three conditions that together leave no entry behind:
 *
 * - it names something readable — a garbled prelude decides nothing;
 * - the file also *applies* classes, which is the shape `@reference` is for. A
 *   stylesheet that declares a theme and applies nothing has no use for one;
 * - the file does not `@import` the package. That import is the unambiguous
 *   "build a stylesheet here", so a `@reference` beside it is the mistake
 *   RI-1617 reports rather than an instruction.
 */
export function referenceSettlesKind(src: string): boolean {
	return readReferenceTargets(src).length > 0 && consumesTheme(src) && !hasRIImportActivation(src);
}

/**
 * What one stylesheet contributes to a theme and what it reached to do it: what
 * `themeCoveredBy` (entry-kind.ts) and `rankEntries` (choose-entry.ts) read.
 */
export interface EntryRelation {
	/**
	 * Its own text declares part of a theme (`@import "rainbowindex"` or a
	 * defining directive); applying classes, or a settling `@reference`, does not.
	 */
	readonly declares: boolean;
	/** The stylesheets its `@import`s reached, in first-visit order; empty when none was read. */
	readonly imported: readonly string[];
	/** Which of `imported` declare part of its theme: with `declares`, all it contributes. */
	readonly themeSources: readonly string[];
	/**
	 * The `@import`s, as written, whose file could not be opened — not a URL, nor a
	 * conditioned import, which is read (entry-kind.ts, "What could not be read") —
	 * each with the aliases that matched it, which a diagnostic names in place of
	 * saying to declare one.
	 */
	readonly unreadImports: readonly UnreadImport[];
	/**
	 * A stylesheet an app would link rather than a file of tokens: it holds CSS
	 * besides the directives, or `@import "rainbowindex"`. Read to break the tie
	 * paths cannot (choose-entry.ts).
	 */
	readonly standsAlone: boolean;
}

/** One stylesheet, with what it reaches, each read once. */
export interface Stylesheet {
	/** `undefined` for a text from nowhere, a `postcss.process()` with no `from`. */
	readonly path: string | undefined;
	/** Its text, as it will be compiled — before any `@import` of it is inlined. */
	readonly text: string;
	/** Its `@import`s inlined through the resolver it was read with. */
	readonly inlined: InlineImportsResult;
	/** What it declares and what its `@import`s reached. */
	readonly relation: EntryRelation;
}

/** A stylesheet that is a file: the entry as the lookup read it, so nothing reads it a second time. */
export interface EntrySheet extends Stylesheet {
	readonly path: string;
}

/** Nothing was read, because nothing needed to be. */
const NOTHING: readonly never[] = Object.freeze([]);

/**
 * The relation of a stylesheet a settling `@reference` says consumes: it reached
 * nothing, since nothing needed reading, declares nothing, and stands alone.
 */
const CONSUMES: EntryRelation = Object.freeze({
	declares: false,
	imported: NOTHING,
	themeSources: NOTHING,
	unreadImports: NOTHING,
	standsAlone: true,
});

/**
 * A stylesheet's relation: a settling `@reference` says it consumes, with nothing
 * read. Otherwise read off each file's own text ({@link InlineImportsResult.resolved}),
 * since the assembled text cannot say which file contributed what, and drops a
 * nested activation.
 */
function relationOf(sheet: Pick<Stylesheet, "text" | "inlined">): EntryRelation {
	const { text } = sheet;
	if (referenceSettlesKind(text)) return CONSUMES;
	const { files, resolved, unreadImports } = sheet.inlined;
	return {
		declares: hasEntryActivation(text),
		imported: files,
		themeSources: resolved
			.filter((file) => hasEntryActivation(file.content))
			.map((file) => file.path),
		unreadImports,
		standsAlone: hasOwnCSSRules(text) || hasRIImportActivation(text),
	};
}

/**
 * `text` under the identity `path`, its `@import`s read through `resolve` on
 * first use, and once — or, with no resolver, left as written, since nothing
 * could open them: a bare text a headless compile was handed with no path. How
 * a PostCSS pass reads a text, since a plain stylesheet's questions need no
 * `@import` read; and how a compile reads one, since it may never ask what the
 * text reached.
 */
export function stylesheetOf(
	text: string,
	path: string,
	resolve: ImportResolver | null,
): EntrySheet;
export function stylesheetOf(
	text: string,
	path: string | undefined,
	resolve: ImportResolver | null,
): Stylesheet;
export function stylesheetOf(
	text: string,
	path: string | undefined,
	resolve: ImportResolver | null,
): Stylesheet {
	let inlined: InlineImportsResult | undefined;
	let relation: EntryRelation | undefined;
	const sheet: Stylesheet = {
		path,
		text,
		get inlined() {
			inlined ??=
				resolve === null
					? nothingInlined(text)
					: inlineDirectiveImports(text, { resolve, from: path });
			return inlined;
		},
		get relation() {
			relation ??= relationOf(sheet);
			return relation;
		},
	};
	return sheet;
}

/**
 * `text` under the identity `path`, read whole now: its `@import`s through
 * `resolve` — a settling `@reference`'s too, though its relation reads none —
 * and what they reached. What an entry lookup reads each stylesheet as, since
 * the project that keeps the answer is stamped with what it read before
 * anything else asks; frozen, as the answer is.
 */
export function wholeStylesheet(text: string, path: string, resolve: ImportResolver): EntrySheet;
export function wholeStylesheet(
	text: string,
	path: string | undefined,
	resolve: ImportResolver,
): Stylesheet;
export function wholeStylesheet(
	text: string,
	path: string | undefined,
	resolve: ImportResolver,
): Stylesheet {
	const inlined = inlineDirectiveImports(text, { resolve, from: path });
	return Object.freeze({ path, text, inlined, relation: relationOf({ text, inlined }) });
}
