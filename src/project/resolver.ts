/**
 * How an `@import` specifier becomes a file: {@link ImportResolver}, one shape
 * for a host and for `project/` alike. It says the file, or why there is none,
 * since each miss is a different fix and RI-1041 says which — or `null`, all a
 * host with an open-document map has to say, which {@link lookUpImport} reads
 * as nothing there. IO-free.
 */

import { type FileMissAt, MISSING } from "./file-miss.js";
import type { AliasMatch } from "./path-aliases.js";

/** A file the resolver found (docs/editor-api.md#reading-imported-files). */
export interface ImportResolution {
	/** Its identity, for cycles and its own imports: one file, one string. */
	path: string;
	content: string;
	/** A package's file rather than the project's; left out, the specifier's shape answers. */
	fromPackage?: boolean;
}

/**
 * Why an `@import` names no file the inliner can read, a different fix each: a
 * file's miss, said with the file that was there ({@link FileMissAt}) — a folder
 * is nothing, since no stylesheet is one — or aliases that matched and named
 * nothing there.
 */
export type ImportMiss =
	| Exclude<FileMissAt, { readonly reason: "not-a-file" }>
	| { readonly reason: "alias"; readonly matches: readonly AliasMatch[] };

/**
 * An `@import` specifier as a file, or why there is none; `from` is the
 * importer, undefined at the entry. `null` is a miss with nothing more to say —
 * all a host with an open-document map has to say — and reads as
 * {@link MISSING} (docs/editor-api.md#reading-imported-files).
 */
export type ImportResolver = (
	specifier: string,
	from: string | undefined,
) => ImportResolution | ImportMiss | null;

/**
 * What `resolve` answers for `specifier`: the file, or why there is none — a
 * `null` read as nothing there, here and nowhere else.
 */
export function lookUpImport(
	resolve: ImportResolver,
	specifier: string,
	from: string | undefined,
): ImportResolution | ImportMiss {
	return resolve(specifier, from) ?? MISSING;
}

/** Whether `resolve` found a file, rather than why there is none. */
export function isImportMiss(found: ImportResolution | ImportMiss): found is ImportMiss {
	return "reason" in found;
}
