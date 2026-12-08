/**
 * How the CLI reads and spells a path: the file a module's import names, the
 * specifier it writes for one, whether a path a command writes to is inside the
 * project, and the line it prints.
 *
 * Which file an import names is read the way the engine reads it
 * (project/specifiers.ts), so a file the compiler takes for imported, `init`
 * does too.
 */

import { dirname, relative, resolve } from "node:path";
import { readImportTargets } from "../css/imports.js";
import { stop } from "../diagnostics.js";
import { classifySpecifier, type SpecifierKind } from "../directives/package-imports.js";
import { slashes, staysInside } from "../paths.js";
import { isLocalSpecifier, isRootRelativeSpecifier, specifierFile } from "../project/specifiers.js";
import { readImports } from "../js/imports.js";

/**
 * `targetFile` as an import from a module in `fromDir`: relative, POSIX, and
 * never bare — a path that does not climb out starts `./`, a dot-folder's too,
 * since a bare specifier names a package ({@link importedFile}).
 */
export function toImportPath(fromDir: string, targetFile: string): string {
	const rel = slashes(relative(fromDir, targetFile));
	return staysInside(rel) ? `./${rel}` : rel;
}

/**
 * The file `specifier` names, imported by the file at `from` in the project at
 * `root` — or `null` for a package's or a URL. A relative one is read from
 * `from`'s folder and a root-relative one from `root`, as Vite and the compiler
 * read them, and a query or a fragment names the same file.
 */
function importedFile(specifier: string, from: string, root: string): string | null {
	if (!isLocalSpecifier(specifier)) return null;
	const file = specifierFile(specifier);
	return isRootRelativeSpecifier(file) ? resolve(root, `.${file}`) : resolve(dirname(from), file);
}

/** The file each of a module's imports names ({@link importedFile}), `null` for a package's or a URL. */
export function importedFiles(source: string, from: string, root: string): (string | null)[] {
	return readImports(source).map(({ specifier }) => importedFile(specifier, from, root));
}

/** Whether the stylesheet `css` imports a specifier of `kind` (`classifySpecifier`), however it spells it. */
export function importsKind(css: string, kind: SpecifierKind): boolean {
	return readImportTargets(css).some((target) => classifySpecifier(target) === kind);
}

/**
 * `path`, absolute, once it is inside the project at `cwd` — whoever named it,
 * by the rule `rainbowindex.json` is read by too (`staysInside`). A flag's path
 * is checked as the command runs (`Invocation.run`, cli/args.ts), and a value
 * merged from a config file where it is merged.
 *
 * `what` is the setting rather than the flag, because the same path can come
 * from a flag or from `rainbowindex.json`, and the message should point at the
 * value rather than at one of the ways in. A path outside stops the command,
 * with RI-1622.
 */
export function insideProject(cwd: string, path: string, what: string): string {
	const full = resolve(cwd, path);
	if (!staysInside(relative(cwd, full))) {
		throw stop(
			"RI-1622",
			`The ${what} "${path}" resolves outside the project. Use a path inside it.`,
		);
	}
	return full;
}

/**
 * A path the way the CLI and the Vite plugin print it to the author: from the
 * project root, with forward slashes on every platform; the root itself is `.`.
 */
export function displayPath(cwd: string, path: string): string {
	return slashes(relative(cwd, path)) || ".";
}
