/**
 * `rainbowindex.json`, as the project model reads it: what `css` and `aliases`
 * mean and which values are usable (docs/cli.md#rainbowindexjson). IO-free, so
 * the entry lookup, the alias reader and an editor host hold it to one
 * validation. Read strictly: an unusable file is RI-1613, never a file holding
 * no setting, since a `css` naming the wrong file in silence would build the
 * wrong stylesheet. Any other field is read past.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { isJSONObject, parseJSONC } from "../jsonc.js";
import { isAbsolutePath, staysInside } from "../paths.js";
import { type FileMiss, missClause } from "./file-miss.js";

export const CONFIG_FILE = "rainbowindex.json";

/** What the entry lookup reads of the file: the entry, and the aliases. */
export interface LookupConfig {
	/** The project's CSS entry, taken before any lookup runs. */
	readonly css?: string;
	/** Import aliases, `{ "@": "src" }`, in the order written (docs/cli.md#aliases). */
	readonly aliases?: Readonly<Record<string, string>>;
}

/** RI-1613, for the file at `path`. */
function configProblem(path: string, reason: string): Diagnostic {
	return diagnostic("RI-1613", `${reason}.`, { file: path });
}

/** RI-1613 for a file that is there and could not be read, with why (`missClause`). */
export function unreadableConfig(path: string, miss: FileMiss): Diagnostic {
	return configProblem(path, missClause(miss));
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

/**
 * The lookup's `css` and `aliases`, validated, or RI-1613 for the first thing
 * wrong with the file: one of them `null`. No other field is read, so no other
 * field can stop a build.
 */
export function readProjectConfig(
	text: string,
	path: string,
):
	| { readonly config: LookupConfig; readonly problem: null }
	| { readonly config: null; readonly problem: Diagnostic } {
	const read = configFields(parseJSONC(text));
	return "problem" in read
		? { config: null, problem: configProblem(path, read.problem) }
		: { config: read, problem: null };
}

/**
 * The fields of a parsed file ({@link parseJSONC}), or what is wrong with the
 * first that cannot be used: `css` is written to, so it is a path that stays
 * inside the project; `aliases` is {@link readAliasMap}'s.
 */
function configFields(raw: unknown): LookupConfig | { readonly problem: string } {
	if (raw === undefined) return { problem: "isn't JSON" };
	if (!isJSONObject(raw)) return { problem: "isn't an object" };
	const { css, aliases } = raw;
	if (css !== undefined) {
		if (typeof css !== "string" || css.trim() === "") return { problem: "`css` isn't a path" };
		if (!staysInside(css)) return { problem: "`css` leaves the project" };
	}
	const read = aliases === undefined ? { aliases: undefined } : readAliasMap(aliases, false);
	return "problem" in read ? read : { css, aliases: read.aliases };
}
