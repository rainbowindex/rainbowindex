/**
 * One spelling per file — the identity the entry model compares paths by. Two
 * spellings of one file (`@import "../Index.css"` on a case-insensitive
 * filesystem, an import through a symlinked folder) break each relation of the
 * model (project/entry-kind.ts), so the resolver's answers, the lookup's
 * candidates and the PostCSS plugin's input file canonicalise here.
 *
 * A hard link stays two files: the OS reports each path as its own, and a
 * checkout writes a hard link out as a copy, so an inode identity would hold
 * only on the machine that made the link.
 *
 * Node-only: an IO-free host compares the ids its own resolver produced
 * (docs/editor-api.md#finding-the-entry).
 */

import { realpathSync } from "node:fs";
import { resolve as resolvePath } from "node:path";

/**
 * The one spelling of `path`: resolved through every symlink and spelled as the
 * filesystem stores it. `.native`, because only the OS call reports a
 * case-insensitive filesystem's stored name. A path with nothing there — a
 * virtual module, a file a bundler is about to write — falls back to its
 * absolute form; once it exists both sides of a comparison resolve it, since
 * both call this.
 */
export function canonicalPath(path: string): string {
	try {
		return realpathSync.native(path);
	} catch {
		return resolvePath(path);
	}
}
