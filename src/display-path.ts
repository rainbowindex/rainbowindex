/**
 * How a path on disk is printed to the author, by every surface that runs on
 * Node and speaks to a console: the CLI, and the Vite plugin through Vite's
 * logger. Its own module, below both, because it reads `node:path`: the
 * browser-safe path helpers (paths.ts) and guards (io.ts) an editor bundle
 * takes in may not.
 */

import { relative } from "node:path";
import { slashes } from "./paths.js";

/**
 * A path the way the CLI and the Vite plugin print it to the author: from the
 * project root, with forward slashes on every platform; the root itself is `.`.
 */
export function displayPath(cwd: string, path: string): string {
	return slashes(relative(cwd, path)) || ".";
}
