// @ts-check

/**
 * Where the repository is, whether a script is the one `node` was started
 * with, and which file a module's import names: what a script asks before
 * anything else. Importing this does no I/O and loads no engine source.
 */

import { existsSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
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

/** The sources TypeScript writes a `.js` file from, in the order they are looked for. */
const SOURCE_EXTENSIONS = [".ts", ".tsx"];

/**
 * The file a relative or absolute specifier written in the module at `from`
 * names, as an absolute path; null for a package or a builtin, which no path
 * names.
 *
 * The sources import each other by the `.js` specifiers TypeScript writes, so a
 * `.js` specifier names the `.ts` or `.tsx` beside it that `exists` finds, and
 * the `.js` itself when there is neither. Any other specifier names the path
 * as written. Whether that file is there is the caller's to ask.
 *
 * @param {string} from The importing module's path.
 * @param {string} specifier
 * @param {(path: string) => boolean} [exists]
 * @returns {string | null}
 */
export function sourceOfSpecifier(from, specifier, exists = existsSync) {
	if (!specifier.startsWith(".") && !specifier.startsWith("/")) return null;
	const path = resolve(dirname(from), specifier);
	if (!path.endsWith(".js")) return path;
	const stem = path.slice(0, -".js".length);
	return (
		SOURCE_EXTENSIONS.map((extension) => stem + extension).find((source) => exists(source)) ?? path
	);
}
