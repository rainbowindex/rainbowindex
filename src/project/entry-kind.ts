/**
 * The entry model: which stylesheet the compiler builds a stylesheet *for*, and
 * what every other one of the project's stylesheets is relative to it — the one
 * statement the lookup, the set-level choice (project/choose-entry.ts) and the
 * compile (compile/reference.ts) read by, so no command is handed a theme the
 * build does not use (docs/editor-api.md#stylesheets-that-are-not-the-entry).
 *
 * ## The rule
 *
 * A stylesheet other than the named entry is referencing when everything it
 * would contribute is already inside the entry ({@link themeCoveredBy}) — the
 * relation, not the `@import` direction, because an entry importing its
 * partial and a component importing the entry are written alike. Compiling the
 * wrong one as an entry repeats the preflight and `:root` below the entry's,
 * over the author's element rules. Three facts settle a kind, in order: a
 * `@reference` ({@link referenceSettlesKind}); being the named file; coverage —
 * an uncovered stylesheet is an entry of its own, since refusing it would lose
 * the only copy of what it declares. A package's stylesheet is a theme source,
 * never a candidate: its activation says nothing about where this project's
 * stylesheet is built.
 *
 * ## What could not be read
 *
 * An `@import` the inliner could not open is a hole in every fact, not an
 * absence: a misspelt folder is a theme the file meant to declare.
 * {@link EntryRelation.unreadImports} records it, and keeps the stylesheet a
 * candidate as a guess ({@link reachesATheme}, {@link settlesProjectEntry}).
 * The author hears RI-1041 (RI-1043, RI-1044) from every compile of the file.
 *
 * Without the set — one open document, a `postcss.process()` with no `from` —
 * the answer is a guess from one file ({@link isEntry}).
 * `__tests__/project/entry/model.test.ts` is the table of shapes. IO-free: the
 * caller passes the resolver.
 */

import { hasEntryActivation, hasRIImportActivation } from "../directives/activation.js";
import type { InlineImportsResult } from "./imports.js";
import {
	type EntryRelation,
	type EntrySheet,
	referenceSettlesKind,
	type Stylesheet,
} from "./stylesheet.js";

/** The project's entry as the lookup named it — the set a per-file question is answered against. */
export interface ProjectEntryScope {
	/** The file the lookup named. */
	readonly path: string;
	/** Every stylesheet the entry's `@import`s reached, transitively, in first-visit order. */
	readonly imported: readonly string[];
}

/** The {@link ProjectEntryScope} a stylesheet is asked against, or `null` with no entry. */
export function scopeOf(entry: EntrySheet | null): ProjectEntryScope | null {
	return entry === null ? null : { path: entry.path, imported: entry.relation.imported };
}

/**
 * Whether everything `sheet` would contribute is already inside `holder` — the
 * holder or a file it imports ("The rule" above). A declaring sheet is covered
 * only when the holder reaches *it* (a partial; with no `path`, never), one
 * declaring nothing once its theme sources are, one with no theme by anything.
 * Paths compare as given: `canonicalPath` on disk, document ids for a host.
 */
export function themeCoveredBy(
	path: string | undefined,
	sheet: Pick<EntryRelation, "declares" | "themeSources">,
	holder: ProjectEntryScope,
): boolean {
	const inside = (file: string): boolean => file === holder.path || holder.imported.includes(file);
	if (sheet.declares && (path === undefined || !inside(path))) return false;
	return sheet.themeSources.every(inside);
}

/**
 * Whether the compiler builds a stylesheet *for* `sheet`. A settling `@reference`
 * says no, and the named file says yes, on their text alone. A covered stylesheet
 * says no. Past those, a guess: it declares a theme, or assembles one from a file
 * without `@import "rainbowindex"` ({@link assemblesAPartial}), so a component
 * importing a second app's entry is still read as the consumer it is. Its imports
 * are read only where the answer rests on them. Nothing reports: the compile of
 * the file owns the import warnings and is handed the same reading.
 */
export function isEntry(sheet: Stylesheet, project: ProjectEntryScope | null): boolean {
	const { path, text } = sheet;
	if (referenceSettlesKind(text)) return false;
	if (project !== null && path !== undefined) {
		if (path === project.path) return true;
		if (themeCoveredBy(path, sheet.relation, project)) return false;
	}
	return hasEntryActivation(text) || assemblesAPartial(sheet.inlined);
}

/**
 * A file it read contributed without `@import "rainbowindex"`: a file carrying it
 * is someone's entry. A package's activation never counts as "built here".
 */
function assemblesAPartial({ resolved }: InlineImportsResult): boolean {
	return resolved.some(
		(file) =>
			hasEntryActivation(file.content) && (file.inPackage || !hasRIImportActivation(file.content)),
	);
}

/**
 * Whether the lookup considers this stylesheet at all: it shows a theme, or has
 * an `@import` nothing could open ("What could not be read" above).
 */
export function reachesATheme(relation: EntryRelation): boolean {
	return showsATheme(relation) || relation.unreadImports.length > 0;
}

/** The part of {@link reachesATheme} that is a fact: its text, or a file it imports, declares. */
export function showsATheme(relation: EntryRelation): boolean {
	return relation.declares || relation.themeSources.length > 0;
}

/**
 * Whether one stage of the lookup settles the entry: one of its stylesheets
 * shows a theme. A stage of guesses does not, so the lookup reads the next and
 * keeps a guess only when that settles nothing either (`settledStage`).
 */
export function settlesProjectEntry(found: ReadonlyMap<string, EntryRelation>): boolean {
	for (const sheet of found.values()) if (showsATheme(sheet)) return true;
	return false;
}
