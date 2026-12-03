/**
 * Import aliases — `@/styles/tokens.css`, `$lib/…`, `~/assets/…` — read where a
 * project declares them, so every surface opens the file its bundler opens
 * (docs/editor-api.md#reading-imported-files, docs/cli.md#aliases). Only files
 * are read; no project code runs. Under Vite nothing here is read: Vite applies
 * neither file to a stylesheet's `@import`, and the Vite plugin has its
 * `resolve.alias`. The layers, first file there wins: aliases given in code,
 * `rainbowindex.json` `aliases`, then tsconfig `paths` by TypeScript's own rules
 * (project/tsconfig.ts). `baseUrl` alone maps nothing: CSS tooling, and every
 * bundler this runs beside, reads a bare specifier as a package.
 *
 * IO-free, so the Node resolver and an editor host share one reader. What was
 * read is kept per instance, by the config a lookup started from, until a file
 * it rests on changes its stamp (project/stamps.ts).
 */

import { BoundedMap, weakMemo } from "../memo.js";
import { aliasNames, CONFIG_FILE, readProjectConfig } from "./config.js";
import { joinPath, normalizePath, parentPath, starPattern } from "../paths.js";
import { stripModuleTilde } from "./specifiers.js";
import { type Kept, keptIn, StampLog, type StampOf } from "./stamps.js";
import {
	type AliasOptions,
	CONFIG_NAMES,
	configLoader,
	type LoadedConfig,
	substituteConfigDir,
} from "./tsconfig.js";

/** How the alias layers read the files they are declared in. */
export interface AliasFileReads {
	/** The text of the file at `path`, or `undefined` when there is none to read. */
	readonly readFile: (path: string) => string | undefined;
	/**
	 * An mtime, or `undefined` when nothing is there. With it the nearest config
	 * is found without reading one; without it, what was read first is kept.
	 */
	readonly stamp?: StampOf;
}

/** What one lookup is scoped to: the project it runs in. */
export interface AliasScope {
	/** Where `rainbowindex.json` is read; `null` reads none. */
	readonly root: string | null;
	/** Aliases given in code (the PostCSS plugin's option), absolute, tried first. */
	readonly aliases?: Readonly<Record<string, string>>;
	/** `false` reads neither declaring file — Vite's reading; given aliases still apply. */
	readonly declared?: boolean;
}

/** An alias that maps a specifier, and what it maps it to. */
export interface AliasMatch {
	/** The key that matched: `@/*` from tsconfig, `@` from rainbowindex.json. */
	readonly key: string;
	/** The file holding it (perhaps a tsconfig extended), or the words for the option. */
	readonly declaredIn: string;
	/** The files it maps the specifier to, in the order they are tried. */
	readonly files: readonly string[];
}

/** What a bare `@import` specifier names, in the order to try it. */
export interface AliasLookup {
	/** The files an alias maps it to, in the order they are tried. The first that is there is the import. */
	readonly files: readonly string[];
	/** Each alias that matched, in `files` order: what a diagnostic names when none is there. */
	readonly matches: readonly AliasMatch[];
	/** What to look up as a package when none is there: `pkg` for css-loader's `~pkg`. */
	readonly packageName: string;
	/**
	 * Every config file the answer rests on, a package's manifest on the way
	 * included, and each nearer place a tsconfig was looked for and is not.
	 */
	readonly restsOn: readonly string[];
}

export interface PathAliases {
	/**
	 * What a bare specifier in a stylesheet in `fromDir` names within `scope`;
	 * `~@/x.css` is looked up as `@/x.css`, aliases first.
	 */
	readonly lookup: (specifier: string, fromDir: string, scope: AliasScope) => AliasLookup;
}

/** One layer, prepared once: what it maps a specifier to, each grammar by its own rule; `null` for no match. */
type AliasLayer = (specifier: string) => AliasMatch | null;

interface PathPattern {
	/** The key as written. */
	readonly key: string;
	readonly prefix: string;
	readonly suffix: string;
	readonly targets: readonly string[];
}

/** Who declares the aliases a scope was given in code. */
export const GIVEN_ALIASES = "the `aliases` option";

/** Configs of each kind an instance keeps — a monorepo's, with room; past it the oldest goes. */
const MAX_KEPT_CONFIGS = 256;

/**
 * The alias reader over a host's file reads (docs/editor-api.md#reading-imported-files).
 * The Node resolver keeps one for the process: its stamps are mtimes, so an
 * edited config is read again on the next lookup.
 */
export function createPathAliases(reads: AliasFileReads): PathAliases {
	const shelf = () =>
		new BoundedMap<string, Kept<AliasLayer | null>>(MAX_KEPT_CONFIGS, { evict: "oldest" });
	const tsconfigs = shelf();
	const projectFiles = shelf();

	/** One answer's reads: each stamped into `log`, each file read once. */
	const readOnce = (log: StampLog) => {
		const texts = new Map<string, string | undefined>();
		return (path: string): string | undefined => {
			log.tried(path);
			if (texts.has(path)) return texts.get(path);
			const text = reads.readFile(path);
			texts.set(path, text);
			return text;
		};
	};

	const exists = (path: string): boolean =>
		reads.stamp === undefined
			? reads.readFile(path) !== undefined
			: reads.stamp(path) !== undefined;

	/** The nearest config at or above `dir`, and every path probed: one appearing there is nearer. */
	const nearestConfig = (dir: string): { config: string | undefined; probed: string[] } => {
		const probed: string[] = [];
		for (let at = normalizePath(dir); ; at = parentPath(at)) {
			for (const name of CONFIG_NAMES) {
				const path = joinPath(at, name);
				probed.push(path);
				if (exists(path)) return { config: path, probed };
			}
			if (parentPath(at) === at) return { config: undefined, probed };
		}
	};

	const tsconfigMapping = (config: string): Kept<AliasLayer | null> =>
		keptIn(tsconfigs, config, reads.stamp, () => {
			const log = new StampLog(reads.stamp);
			const value = projectPaths(config, configLoader(readOnce(log)));
			return { value, stamps: log.stamps };
		});

	const projectFileMapping = (root: string): Kept<AliasLayer | null> => {
		const file = joinPath(root, CONFIG_FILE);
		return keptIn(projectFiles, file, reads.stamp, () => {
			const log = new StampLog(reads.stamp);
			return { value: rainbowindexAliases(file, readOnce(log)), stamps: log.stamps };
		});
	};

	/** Given aliases, prepared once per object; absolute targets, so the base is never read. */
	const givenMapping = weakMemo((aliases: Readonly<Record<string, string>>) =>
		objectForm(aliases, "/", GIVEN_ALIASES),
	);

	return {
		lookup(specifier, fromDir, scope) {
			const asked = stripModuleTilde(specifier);
			const read: Kept<AliasLayer | null>[] = [];
			const probed: string[] = [];
			if (scope.declared !== false) {
				if (scope.root !== null) read.push(projectFileMapping(scope.root));
				const nearest = nearestConfig(fromDir);
				probed.push(...nearest.probed);
				if (nearest.config !== undefined) read.push(tsconfigMapping(nearest.config));
			}
			const layers = [
				scope.aliases === undefined ? null : givenMapping(scope.aliases),
				...read.map((kept) => kept.value),
			];
			const matches = layers.flatMap((layer) => {
				const match = layer?.(asked) ?? null;
				return match === null ? [] : [match];
			});
			return {
				files: matches.flatMap((match) => match.files),
				matches,
				packageName: asked,
				restsOn: [...new Set([...probed, ...read.flatMap((kept) => [...kept.stamps.keys()])])],
			};
		},
	};
}

// ---------------------------------------------------------------------------
// rainbowindex.json and code — the object form
// ---------------------------------------------------------------------------

/**
 * `{ "@": "src" }` read from `base`: the first key, in the order written, that
 * names the specifier (config.ts, `aliasNames`).
 */
function objectForm(
	aliases: Readonly<Record<string, string>>,
	base: string,
	declaredIn: string,
): AliasLayer {
	const targets = Object.entries(aliases);
	return (specifier) => {
		for (const [key, target] of targets) {
			if (!aliasNames(key, specifier)) continue;
			return { key, declaredIn, files: [joinPath(base, target + specifier.slice(key.length))] };
		}
		return null;
	};
}

/**
 * `aliases` in the `rainbowindex.json` at `file`, or `null`. An unusable file is
 * no aliases here: the entry lookup stops the command with RI-1613.
 */
function rainbowindexAliases(
	file: string,
	read: (path: string) => string | undefined,
): AliasLayer | null {
	const text = read(file);
	if (text === undefined) return null;
	const aliases = readProjectConfig(text, file).config?.aliases;
	return aliases === undefined ? null : objectForm(aliases, parentPath(file), file);
}

// ---------------------------------------------------------------------------
// tsconfig.json — `paths`, out of what project/tsconfig.ts read
// ---------------------------------------------------------------------------

/**
 * `config`'s `paths`, or for a solution declaring none, the first reference that
 * declares some. A referenced solution's references are not read: its files are
 * not the ones asking.
 */
function projectPaths(config: string, load: (file: string) => LoadedConfig): AliasLayer | null {
	const loaded = load(config);
	const own = pathsMapping(loaded.options, parentPath(config));
	if (own !== null || !loaded.solution) return own;
	for (const reference of loaded.references) {
		const referenced = pathsMapping(load(reference).options, parentPath(reference));
		if (referenced !== null) return referenced;
	}
	return null;
}

/**
 * The mapping merged options make, `${configDir}` being the config the lookup
 * started from whichever file wrote it; `null` when nothing in `paths` can match.
 */
function pathsMapping(options: AliasOptions, configDir: string): AliasLayer | null {
	const { paths, baseUrl } = options;
	if (paths === undefined) return null;
	const substituted = (target: string): string => substituteConfigDir(target, configDir);
	const exact = new Map<string, readonly string[]>();
	const patterns: PathPattern[] = [];
	for (const [key, value] of Object.entries(paths.map)) {
		if (!Array.isArray(value)) continue;
		const targets = value.filter((target) => typeof target === "string").map(substituted);
		const pattern = starPattern(key);
		if (pattern !== null) patterns.push({ key, ...pattern, targets });
		else if (!key.includes("*")) exact.set(key, targets);
	}
	if (exact.size === 0 && patterns.length === 0) return null;
	const base = baseUrl === undefined ? parentPath(paths.declaredIn) : substituted(baseUrl);
	return pathsLayer(exact, patterns, base, paths.declaredIn);
}

/** The exact key, else the longest-prefix pattern, the first written on a tie: TypeScript's. */
function pathsLayer(
	exact: ReadonlyMap<string, readonly string[]>,
	patterns: readonly PathPattern[],
	base: string,
	declaredIn: string,
): AliasLayer {
	return (specifier) => {
		const targets = exact.get(specifier);
		if (targets !== undefined) {
			return {
				key: specifier,
				declaredIn,
				files: targets.map((target) => joinPath(base, target)),
			};
		}
		let best: PathPattern | undefined;
		for (const pattern of patterns) {
			if (best !== undefined && pattern.prefix.length <= best.prefix.length) continue;
			if (
				specifier.length >= pattern.prefix.length + pattern.suffix.length &&
				specifier.startsWith(pattern.prefix) &&
				specifier.endsWith(pattern.suffix)
			) {
				best = pattern;
			}
		}
		if (best === undefined) return null;
		const star = specifier.slice(best.prefix.length, specifier.length - best.suffix.length);
		// TypeScript substitutes only a star that matched something, and substitutes
		// the first `*` of the target.
		const files = best.targets.map((target) =>
			joinPath(base, star === "" ? target : target.replace("*", star)),
		);
		return { key: best.key, declaredIn, files };
	};
}
