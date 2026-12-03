/**
 * `rainbowindex.json`, as the project model reads it: what `css` and `aliases`
 * mean and which values are usable (docs/cli.md#rainbowindexjson). IO-free, so
 * the entry lookup, the alias reader and an editor host hold it to one
 * validation. Read strictly: an unusable file is RI-1613, never a file holding
 * no setting, since a `css` naming the wrong file in silence would build the
 * wrong stylesheet. Any other field is read past.
 */

import { type Diagnostic, DiagnosticError, diagnostic } from "../diagnostics.js";
import { isJSONObject, parseJSONC } from "../jsonc.js";
import { isAbsolutePath, staysInside } from "../paths.js";

export const CONFIG_FILE = "rainbowindex.json";

/** What the entry lookup reads of the file: the entry, and the aliases. */
export interface LookupConfig {
	/** The project's CSS entry, taken before any lookup runs. */
	readonly css?: string;
	/** Import aliases, `{ "@": "src" }`, in the order written (docs/cli.md#aliases). */
	readonly aliases?: Readonly<Record<string, string>>;
}

/** RI-1613, for the file at `path`, as a diagnostic. */
function configProblem(path: string, reason: string): Diagnostic {
	return diagnostic("RI-1613", `${reason}.`, { file: path });
}

/** RI-1613, for the file at `path`, to throw where a command stops. */
function invalidConfig(path: string, reason: string): DiagnosticError {
	return new DiagnosticError(configProblem(path, reason));
}

/** RI-1613 for a file that is there and could not be read, with why. */
export function unreadableConfig(path: string, why: string): Diagnostic {
	return configProblem(path, `couldn't be read (${why})`);
}

/** A path inside the project: `css` is written to, so it may not leave it. */
function projectPath(value: unknown, field: string, path: string): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || value.trim() === "") {
		throw invalidConfig(path, `\`${field}\` isn't a path`);
	}
	if (!staysInside(value)) throw invalidConfig(path, `\`${field}\` leaves the project`);
	return value;
}

/**
 * An alias key as matched, or `null` for one nothing can match. A trailing `/`
 * is dropped (`"~/"` names `~/…`); a `*` is refused, as the object form has no
 * patterns.
 */
function aliasKey(written: string): string | null {
	const key = written.replace(/\/+$/, "");
	return key === "" || key.includes("*") ? null : key;
}

/**
 * Whether `specifier` is one an alias key names: the key itself, or the key and
 * a `/` before the rest, which is @rollup/plugin-alias's test. The object form
 * of `rainbowindex.json` and code asks it (project/path-aliases.ts), and so does
 * the Vite resolver, of a string `find` (integrations/vite/resolver.ts).
 */
export function aliasNames(key: string, specifier: string): boolean {
	return specifier === key || specifier.startsWith(`${key}/`);
}

/**
 * An alias map, from `rainbowindex.json` or the PostCSS option alike: every key
 * as the specifier it names ({@link aliasKey}), the first of two keys naming one
 * specifier winning, and every value a path. A file's value may climb out with
 * `..`, as it is only read through, but may not be absolute, which would make
 * the file true on one machine only; code's may (`absolute`). Otherwise, what
 * is wrong with the first entry that is not one.
 */
export function readAliasMap(
	value: unknown,
	absolute: boolean,
): { readonly aliases: Readonly<Record<string, string>> } | { readonly problem: string } {
	if (!isJSONObject(value)) return { problem: "`aliases` isn't an object of paths" };
	const aliases: Record<string, string> = {};
	for (const [written, target] of Object.entries(value)) {
		const key = aliasKey(written);
		if (key === null) {
			return { problem: `\`aliases\` has a key, "${written}", no specifier can be written with` };
		}
		if (typeof target !== "string" || target.trim() === "") {
			return { problem: `\`aliases\` maps "${written}" to something that isn't a path` };
		}
		if (!absolute && isAbsolutePath(target)) {
			return {
				problem: `\`aliases\` maps "${written}" to an absolute path; write it relative to the folder holding the file`,
			};
		}
		if (!Object.hasOwn(aliases, key)) aliases[key] = target;
	}
	return { aliases };
}

/** `aliases` in `rainbowindex.json` ({@link readAliasMap}), or RI-1613. */
function validAliases(value: unknown, path: string): Readonly<Record<string, string>> | undefined {
	if (value === undefined) return undefined;
	const read = readAliasMap(value, false);
	if ("problem" in read) throw invalidConfig(path, read.problem);
	return read.aliases;
}

/** The file's value as read ({@link parseJSONC}): an object, or RI-1613. */
function configObject(value: unknown, path: string): Readonly<Record<string, unknown>> {
	if (value === undefined) throw invalidConfig(path, "isn't JSON");
	if (!isJSONObject(value)) throw invalidConfig(path, "isn't an object");
	return value;
}

/** The fields the entry lookup reads, validated. */
function lookupFields(raw: Readonly<Record<string, unknown>>, path: string): LookupConfig {
	return { css: projectPath(raw.css, "css", path), aliases: validAliases(raw.aliases, path) };
}

/**
 * {@link parseProjectConfig}, for a reader that does not stop: the file's fields
 * or RI-1613, one of them `null`.
 */
export function readProjectConfig(
	text: string,
	path: string,
):
	| { readonly config: LookupConfig; readonly problem: null }
	| { readonly config: null; readonly problem: Diagnostic } {
	try {
		return { config: parseProjectConfig(text, path), problem: null };
	} catch (err) {
		if (err instanceof DiagnosticError) return { config: null, problem: err.diagnostic };
		throw err;
	}
}

/**
 * The lookup's `css` and `aliases`, validated: RI-1613 is thrown. No other field
 * is read, so no other field can stop a build.
 */
function parseProjectConfig(text: string, path: string): LookupConfig {
	return lookupFields(configObject(parseJSONC(text), path), path);
}
