/**
 * A tsconfig read the way TypeScript reads it, for the one thing the compiler
 * wants of one: the `paths` and `baseUrl` a project's `@import` aliases map
 * through (project/path-aliases.ts).
 *
 * The file is written for TypeScript, so the rules are TypeScript's own rather
 * than an approximation of them: comments and trailing commas; `extends` as a
 * string or an array, relative or a package, later entries overriding earlier
 * ones and the file's own options overriding all of them — `null` included,
 * which clears what a base set — a cycle contributing nothing; `baseUrl`
 * relative to the file that declares it; `${configDir}` as the folder of the
 * config the lookup started from; a package `extends` resolved as TypeScript
 * resolves it (project/tsconfig-extends.ts). A solution-style config — `{ "files": [], "references":
 * [...] }` with no `include`, create-vite's root — holds no files of its own,
 * so it says which projects it references and the alias reader takes a file's
 * options from one of them.
 *
 * IO-free: every read goes through the `read` the caller hands over, which is
 * what lets the reader stamp what an answer rests on.
 */

import { isJSONObject, parseJSONC } from "../jsonc.js";
import { joinPath, parentPath } from "../paths.js";
import { type ConfigRead, extendedConfigs } from "./tsconfig-extends.js";

/** The names a project's config is found under, in the order TypeScript looks. */
export const CONFIG_NAMES = ["tsconfig.json", "jsconfig.json"] as const;

/**
 * How many `extends` hops are followed from the config a lookup starts at:
 * sixteen, so a chain of seventeen files — that config and the sixteen it
 * extends in turn — is read whole, and a file further down is not. TypeScript
 * follows any number and detects a cycle; the cap is past anything written by
 * hand, and keeps a generated chain from being a cost.
 */
const MAX_CONFIG_HOPS = 16;

/** TypeScript's placeholder for the folder of the config a lookup started from. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: TypeScript's literal placeholder, matched as text.
const CONFIG_DIR = "${configDir}";

/** The options the aliases need, merged the way TypeScript merges them. */
export interface AliasOptions {
	/**
	 * `paths`, with the config that declared it: a target resolves from that
	 * config's folder when no `baseUrl` is in effect, and a diagnostic names it.
	 */
	readonly paths?: DeclaredPaths | undefined;
	/** Absolute, or still starting with `${configDir}`. */
	readonly baseUrl?: string | undefined;
}

export interface DeclaredPaths {
	readonly map: Readonly<Record<string, unknown>>;
	readonly declaredIn: string;
}

export interface LoadedConfig {
	readonly options: AliasOptions;
	/** The configs its `references` name, in order. */
	readonly references: readonly string[];
	/**
	 * Whether it is a solution: `files: []` and no `include` of its own — a
	 * config that holds no files, and exists to name the projects that do.
	 */
	readonly solution: boolean;
}

const NO_CONFIG: LoadedConfig = { options: {}, references: [], solution: false };

/**
 * A reader of configs, each with everything it `extends` applied: each base in
 * order, a later one overriding an earlier one, the file's own options
 * overriding them all. A base already on the chain from the config asked is a
 * cycle and contributes nothing, as TypeScript has it; a file that is not there,
 * or is not JSON with comments, contributes nothing either.
 *
 * One reader serves one question: it keeps each config it merged by its path, so
 * a graph that branches merges each file once, and what a cycle or the hop cap
 * cuts off depends on the config the question started from. Kept across
 * questions, it would depend on which was asked first.
 */
export function configLoader(read: ConfigRead): (path: string) => LoadedConfig {
	const loaded = new Map<string, LoadedConfig>();
	const load = (path: string, stack: readonly string[]): LoadedConfig => {
		const known = loaded.get(path);
		if (known !== undefined) return known;
		const config = merged(path, stack, read, load);
		loaded.set(path, config);
		return config;
	};
	return (path) => load(path, []);
}

function merged(
	path: string,
	stack: readonly string[],
	read: ConfigRead,
	load: (path: string, stack: readonly string[]) => LoadedConfig,
): LoadedConfig {
	const text = read(path);
	const json = text === undefined ? undefined : parseJSONC(text);
	if (!isJSONObject(json)) return NO_CONFIG;
	const dir = parentPath(path);
	let inherited: AliasOptions = {};
	if (stack.length < MAX_CONFIG_HOPS) {
		for (const extended of extendedConfigs(json.extends, dir, read)) {
			if (extended === path || stack.includes(extended)) continue;
			inherited = { ...inherited, ...load(extended, [...stack, path]).options };
		}
	}
	return {
		options: { ...inherited, ...ownOptions(json.compilerOptions, path) },
		references: referencedConfigs(json.references, dir),
		solution:
			Array.isArray(json.files) &&
			json.files.length === 0 &&
			(json.include === undefined || (Array.isArray(json.include) && json.include.length === 0)),
	};
}

/**
 * The options the config at `file` declares itself. `paths` carries the file
 * it was declared in, so an inherited `paths` resolves from its own folder;
 * `baseUrl` is made absolute from its own file here for the same reason. `null`
 * is a value: it clears what a base set, as TypeScript reads it.
 */
function ownOptions(compilerOptions: unknown, file: string): AliasOptions {
	if (!isJSONObject(compilerOptions)) return {};
	const { paths, baseUrl } = compilerOptions;
	return {
		...(isJSONObject(paths)
			? { paths: { map: paths, declaredIn: file } }
			: paths === null
				? { paths: undefined }
				: {}),
		...(typeof baseUrl === "string"
			? {
					baseUrl: startsWithConfigDir(baseUrl) ? baseUrl : joinPath(parentPath(file), baseUrl),
				}
			: baseUrl === null
				? { baseUrl: undefined }
				: {}),
	};
}

/** TypeScript's test: the placeholder, in any case, at the very start. */
function startsWithConfigDir(value: string): boolean {
	return value.slice(0, CONFIG_DIR.length).toLowerCase() === CONFIG_DIR.toLowerCase();
}

/**
 * `target` with `${configDir}` read as `configDir` — the folder of the config
 * the lookup started from, whichever file in its chain wrote it — or itself.
 */
export function substituteConfigDir(target: string, configDir: string): string {
	return startsWithConfigDir(target)
		? joinPath(configDir, target.replace(CONFIG_DIR, "./"))
		: target;
}

/**
 * The configs a config's `references` name, from `dir`: a path ending in
 * `.json` is that file, anything else a folder holding `tsconfig.json` —
 * TypeScript's rule, which never asks the disk.
 */
function referencedConfigs(value: unknown, dir: string): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((reference) => {
		if (!isJSONObject(reference) || typeof reference.path !== "string") return [];
		const path = joinPath(dir, reference.path);
		return [path.endsWith(".json") ? path : joinPath(path, "tsconfig.json")];
	});
}
