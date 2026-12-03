/**
 * Why there is no file to read at a path: the one spelling every reader in
 * project/ answers with. Each reader keeps its own policy for a reason — an
 * `@import` passes over a folder, the entry lookup lists an unreadable
 * candidate — and none of them re-spells the shape to apply it.
 */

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

/** A {@link FileMiss} on disk, where a file too large to read always has its size. */
export type DiskMiss =
	| Exclude<FileMiss, { readonly reason: "too-large" }>
	| { readonly reason: "too-large"; readonly bytes: number };

/** A file's text, or why there is none. */
export type FileRead = string | FileMiss;

/** Nothing at the path. */
export const MISSING: Extract<FileMiss, { readonly reason: "missing" }> = Object.freeze({
	reason: "missing",
});

/** What a miss other than nothing there says, as the clause after a file's name. */
export function missMessage(miss: Exclude<FileMiss, { readonly reason: "missing" }>): string {
	switch (miss.reason) {
		case "not-a-file":
			return "it's a folder, not a file";
		case "too-large":
			return "it's too large to read";
		case "unreadable":
			return miss.message;
	}
}
