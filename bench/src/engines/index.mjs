// @ts-check

/**
 * The engines under test: everything the harness knows about each one, in one
 * place. Its label, the package whose version a record names, the file that
 * points it at the tree, how the watched tier reaches its watch path, its
 * command-line tool, its adapter and its known hot spots. Adding an engine is
 * an entry here, an adapter module beside this one and its pinned dependencies
 * in `bench/package.json`; no other module has to learn its name.
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/**
 * A fixture file, as written into the tree the source glob is relative to.
 *
 * @typedef {object} EngineFile
 * @property {string} name
 * @property {(glob: string) => string} content
 */

/** @typedef {import("../tree.mjs").Source} Source */

/**
 * What an engine is constructed from.
 *
 * @typedef {object} Setup
 * @property {readonly Source[]} sources The tree, in memory, as it was read.
 * @property {string} configText The text of the engine's `config` file: the CSS
 *   entry rainbowindex and Tailwind compile. UnoCSS's is a module, which its
 *   adapter imports rather than reads (`./unocss.config.mjs`).
 * @property {string} configPath Where the `config` file is.
 * @property {string} dir The fixture tree, on disk.
 */

/**
 * The library tier: an engine handed the in-memory tree on every call. The
 * tree is the harness's session (`../harness.mjs`), which edits it between
 * calls; the engine keeps whatever it caches of its own, and nothing of the
 * tree.
 *
 * @typedef {object} LibraryEngine
 * @property {(sources: readonly Source[]) => Promise<{ css: string }>} build
 * @property {(sources: readonly Source[]) => void | Promise<void>} scan
 *   Extraction alone, with no CSS generated.
 */

/**
 * The watched tier: the path the engine's own watch mode runs, over the tree
 * on disk. `build()` returns null for the CSS when the engine skipped the
 * build because nothing new turned up, as Tailwind's CLI does. The harness
 * writes each edit to disk (`../harness.mjs`) and tells `changed`, which an
 * engine that finds its own changes, as rainbowindex's scan cache does, leaves
 * out. Files reported before a build are all read by that build.
 *
 * @typedef {object} WatchedEngine
 * @property {() => Promise<{ css: string | null }>} build
 * @property {(path: string, content: string) => void} [changed] What a watcher
 *   would report after a file was saved.
 */

/**
 * An engine's adapter module.
 *
 * @typedef {object} Adapter
 * @property {(setup: Setup) => Promise<LibraryEngine>} createEngine
 * @property {(setup: Setup) => Promise<WatchedEngine>} createWatchedEngine
 */

/**
 * @typedef {object} EngineSpec
 * @property {string} label
 * @property {string} package The installed package a row records the version of.
 * @property {EngineFile} config The file that points the engine at the tree.
 * @property {string} watchedPath How the watched tier reaches the engine's watch
 *   path, as the results' Method section says it after the engine's label.
 * @property {{ bin: string; args: (glob: string, config: string, out: string) => string[] }} cli
 *   Its command-line tool, writing to `out`.
 * @property {() => Promise<Adapter>} adapter
 * @property {readonly string[]} [hotSpots] Functions a watched rebuild's
 *   profile names by rank (`../profile.mjs`), so a re-measure of a known cost does
 *   not depend on reading the whole table. Each matches a function name it starts.
 */

/**
 * UnoCSS is configured in JS, so its "entry" is a config module. The
 * configuration itself is `unoConfig()` in `./unocss.config.mjs`, which the
 * adapter builds its generator from, so the CLI tier's file imports it rather
 * than spelling it again. It imports `defineConfig` from `unocss` as a user's
 * config does, which loads that package's presets, and the CLI tier pays for
 * that as a user's would.
 */
const UNO_CONFIG = () => `import { defineConfig } from "unocss";
import { unoConfig } from ${JSON.stringify(new URL("./unocss.config.mjs", import.meta.url).href)};

export default defineConfig(unoConfig());
`;

/**
 * The engines, in the order every table lists them.
 *
 * The CSS entries differ because the three spell "load the default theme"
 * differently; the utilities they are then asked to compile are identical.
 * Tailwind gets `source(none)` and an explicit `@source`, because its default
 * is to walk the whole directory the entry lives in — which would have it
 * scanning `manifest.json`, a file holding every class in the tree, and
 * comparing its output against two engines that never saw it. The `@source`
 * lines are read by the CLI tier; the library tier injects the same files
 * directly and both `compileProject` and `compile` ignore the glob there.
 *
 * Every CLI writes inside the fixture tree: the rainbowindex CLI refuses an
 * output path outside the project root, and the other two are pointed at the
 * same place so nothing is measuring a different filesystem.
 *
 * @type {Readonly<Record<"rainbowindex" | "tailwind" | "unocss", EngineSpec>>}
 */
export const ENGINES = Object.freeze({
	rainbowindex: {
		label: "rainbowindex",
		package: "rainbowindex",
		config: {
			name: "entry.rainbowindex.css",
			content: (glob) => `@import "rainbowindex/tailwind.css";\n@source "${glob}";\n`,
		},
		watchedPath:
			"`postcss([rainbowindex()])`, whose per-file scan cache re-reads only what moved (an upper " +
			"bound: watch mode also skips the per-file `stat()` this path still pays)",
		cli: {
			bin: "rainbowindex",
			args: (glob, config, out) => [glob, "--css", config, "-o", out],
		},
		adapter: () => import("./rainbowindex.mjs"),
		// PostCSS's AST work on the watched path. A watched rebuild scans one file,
		// so what it pays for is PostCSS re-parsing and re-assembling the generated
		// stylesheet, which these do; a profile of one put the class extractor at
		// 0.0%.
		hotSpots: ["prepend", "removeChild", "parse", "stringify"],
	},
	tailwind: {
		label: "Tailwind CSS",
		package: "tailwindcss",
		config: {
			name: "entry.tailwind.css",
			content: (glob) => `@import "tailwindcss" source(none);\n@source "${glob}";\n`,
		},
		watchedPath: "one long-lived `Scanner` given just the changed file, as its CLI does",
		cli: { bin: "tailwindcss", args: (_glob, config, out) => ["-i", config, "-o", out] },
		adapter: () => import("./tailwind.mjs"),
	},
	unocss: {
		label: "UnoCSS",
		package: "@unocss/core",
		config: { name: "uno.config.mjs", content: UNO_CONFIG },
		watchedPath: "a per-module token union, as its Vite plugin does",
		// The UnoCSS CLI takes its glob positionally.
		cli: { bin: "unocss", args: (glob, config, out) => [glob, "--config", config, "-o", out] },
		adapter: () => import("./unocss.mjs"),
	},
});

/** @typedef {keyof typeof ENGINES} EngineId */

/** Every engine's id, in table order. */
export const ENGINE_IDS = /** @type {EngineId[]} */ (Object.keys(ENGINES));

/**
 * The installed version of an engine.
 *
 * @param {EngineId} id
 * @returns {string}
 */
export function engineVersion(id) {
	return require(`${ENGINES[id].package}/package.json`).version;
}

/**
 * What every record and row names: which engine, at which version, over which
 * tree.
 *
 * @param {EngineId} id
 * @param {import("../tree.mjs").SizeId} size
 * @returns {import("../protocol.mjs").Subject}
 */
export function engineSubject(id, size) {
	return { engine: id, label: ENGINES[id].label, version: engineVersion(id), size };
}
