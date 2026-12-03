// @ts-check

/**
 * Where the repository is, and whether a script is the one `node` was started
 * with: what a script asks before anything else. Importing this does no I/O.
 */

import { existsSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root, absolute. */
export const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/**
 * Whether the module whose `import.meta.url` is `url` is the script `node` was
 * started with.
 *
 * Real paths on both sides. Node runs a script from its real path, so through a
 * symlink (macOS `/tmp`, a linked checkout) `import.meta.url` and
 * `process.argv[1]` are two spellings of one file: a plain comparison is false,
 * and the script does nothing and exits 0, which for `--check` is a pass that
 * checked nothing.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function isMain(url) {
	const script = process.argv[1];
	if (script === undefined || !existsSync(script)) return false;
	return realpathSync(script) === realpathSync(fileURLToPath(url));
}
