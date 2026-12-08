/**
 * Why there is no file to read at a path, and how that is said: the one union
 * every reader in project/ answers with ({@link FileMiss}, and
 * {@link FileMissAt} where the reader names the file), the one way a host's
 * `undefined` or throw becomes one ({@link readOrMiss}), and the one wording
 * ({@link missClause}) every diagnostic about an unread file composes. Each
 * reader keeps its own policy for a reason — an `@import` passes over a
 * folder, the entry lookup lists an unreadable candidate ({@link hidesEntry}) —
 * and applies it to this shape. IO-free.
 */

import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { errorMessage } from "../io.js";
import { megabytes } from "../text.js";

/**
 * Nothing there; something there that is not a file; a file over the size the
 * reader takes, with its size where the reader knows it; or a file that could
 * not be read, with why.
 */
export type FileMiss =
	| { readonly reason: "missing" }
	| { readonly reason: "not-a-file" }
	| { readonly reason: "too-large"; readonly bytes?: number }
	| { readonly reason: "unreadable"; readonly message: string };

/**
 * A {@link FileMiss} said with the file it is about: what a reader that tries
 * more than one path answers, so what is said names the one that was there.
 * Nothing there names no file.
 */
export type FileMissAt =
	| Extract<FileMiss, { readonly reason: "missing" }>
	| (Exclude<FileMiss, { readonly reason: "missing" }> & { readonly path: string });

/** A file's text, or why there is none. */
export type FileRead = string | FileMiss;

/** Nothing at the path. */
export const MISSING: Extract<FileMiss, { readonly reason: "missing" }> = Object.freeze({
	reason: "missing",
});

/** Something at the path that is not a file. */
export const NOT_A_FILE: Extract<FileMiss, { readonly reason: "not-a-file" }> = Object.freeze({
	reason: "not-a-file",
});

/**
 * What `read` answers for `path`, as a host's reads are taken: its `undefined`
 * as nothing there, and its throw as a file that could not be read.
 */
export function readOrMiss(read: (path: string) => FileRead | undefined, path: string): FileRead {
	try {
		return read(path) ?? MISSING;
	} catch (err) {
		return { reason: "unreadable", message: errorMessage(err) };
	}
}

/**
 * Whether a miss may hide a file meant to be read: something is on the path
 * and it is not what the path names, or it could not be opened. Nothing there,
 * or a file too large to be a stylesheet, hides nothing.
 */
export function hidesEntry(miss: FileMiss): boolean {
	return miss.reason === "not-a-file" || miss.reason === "unreadable";
}

/**
 * What a miss says of the file, as the predicate after its name — `"a.css"
 * isn't there` — which RI-1041, RI-1404, RI-1605 and RI-1613 each compose.
 */
export function missClause(miss: FileMiss): string {
	switch (miss.reason) {
		case "missing":
			return "isn't there";
		case "not-a-file":
			return "is a folder, not a file";
		case "too-large": {
			const limit = `the ${megabytes(MAX_DIRECTIVE_INPUT_SIZE)} MB a stylesheet may be`;
			return miss.bytes === undefined
				? `is over ${limit}`
				: `is ${megabytes(miss.bytes)} MB, over ${limit}`;
		}
		case "unreadable":
			return `is there and couldn't be opened (${miss.message})`;
	}
}
