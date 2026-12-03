// @ts-check

/**
 * How a scenario opens an engine over a fixture tree: the setup every adapter
 * is constructed from, and the session every rebuild scenario edits and
 * rebuilds, on either tier.
 */

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { ENGINES, engineVersion } from "./engines/index.mjs";
import { editStream } from "./mutate.mjs";
import { EDIT_TARGET, loadSources } from "./tree.mjs";

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./engines/index.mjs").Setup} Setup */
/** @typedef {import("./engines/index.mjs").Adapter} Adapter */

/**
 * An engine with its adapter loaded. Loading is kept apart from `setup`, so a
 * cold build can time reading the tree without timing the module import.
 *
 * @param {EngineId} id
 */
export async function loadEngine(id) {
	const spec = ENGINES[id];
	/** @type {Adapter} */
	const adapter = await spec.adapter();
	return {
		id,
		label: spec.label,
		version: engineVersion(id),
		adapter,
		/**
		 * The tree read into memory and the engine's file read off disk: what an
		 * adapter is constructed from.
		 *
		 * @param {string} dir The fixture tree.
		 * @returns {Promise<Setup>}
		 */
		async setup(dir) {
			const sources = await loadSources(dir);
			const configPath = join(dir, spec.config.name);
			return { sources, configText: await readFile(configPath, "utf8"), configPath, dir };
		},
	};
}

/** @typedef {Awaited<ReturnType<typeof loadEngine>>} LoadedEngine */

/**
 * Each tier's engine over the tree, as a session drives it: `build` compiles
 * the tree as it now stands, and `save` writes a file of it the way an editor
 * would.
 */
const TIERS = Object.freeze({
	/**
	 * The library tier: the engine is handed the in-memory tree on every call,
	 * and an edit replaces one file of the session's own copy, the way a watcher
	 * would after a save. The engine holds no copy of it, and nothing on disk
	 * changes.
	 *
	 * @param {LoadedEngine} engine
	 * @param {Setup} setup
	 */
	async library(engine, setup) {
		const library = await engine.adapter.createEngine(setup);
		let tree = setup.sources;
		return {
			build: () => library.build(tree),
			scan: () => library.scan(tree),
			/** @param {string} path @param {string} content */
			save(path, content) {
				tree = tree.map((source) => (source.path === path ? { ...source, content } : source));
			},
		};
	},
	/**
	 * The watched tier: the path the engine's own watch mode runs, over the tree
	 * on disk. An edit writes the file and tells the engine what a watcher would.
	 *
	 * @param {LoadedEngine} engine
	 * @param {Setup} setup
	 */
	async watched(engine, setup) {
		const watched = await engine.adapter.createWatchedEngine(setup);
		return {
			build: () => watched.build(),
			/** @param {string} path @param {string} content */
			async save(path, content) {
				await writeFile(path, content);
				watched.changed?.(path, content);
			},
		};
	},
});

/** @typedef {keyof typeof TIERS} Tier */

/** Every tier, library first. */
export const TIER_IDS = /** @type {Tier[]} */ (Object.keys(TIERS));

/**
 * An engine opened over a tree, on one tier, and proven fresh.
 *
 * @typedef {object} Session
 * @property {() => Promise<{ css: string | null }>} build Compiles the tree as it
 *   now stands. The watched tier's CSS is null when the engine skipped the build.
 * @property {() => Promise<void>} edit Saves the next edit to `EDIT_TARGET`.
 * @property {() => Promise<void>} close Puts `EDIT_TARGET`'s baseline back.
 */

/**
 * @overload
 * @param {LoadedEngine} engine
 * @param {string} dir
 * @param {"library"} tier
 * @returns {Promise<Session & { scan(): void | Promise<void> }>} With `scan`:
 *   extraction alone, over the tree as it now stands.
 */
/**
 * @overload
 * @param {LoadedEngine} engine
 * @param {string} dir
 * @param {Tier} tier
 * @returns {Promise<Session>}
 */
/**
 * An engine over the fixture tree in `dir`, in the state a dev server is in
 * once the first build has finished — and proven, before anything is timed: one
 * edit, one rebuild, and the edit's class had better be in the stylesheet. Each
 * engine here is trusted with a cache, and a cache that goes stale shows up as a
 * very good number rather than as a failure, on either tier.
 *
 * The edits all land in `EDIT_TARGET`, the same edits on both tiers, and the
 * session makes them. Closing it puts the file's baseline back; `ensureFixtures`,
 * which precedes every read of a tree, writes it too, so a session that was
 * killed before it closed leaves nothing behind either.
 *
 * @param {LoadedEngine} engine
 * @param {string} dir
 * @param {Tier} tier
 * @returns {Promise<Session & { scan?(): void | Promise<void> }>}
 */
export async function openSession(engine, dir, tier) {
	const setup = await engine.setup(dir);
	const opened = await TIERS[tier](engine, setup);

	const edits = editStream();
	const path = join(dir, EDIT_TARGET.path);
	/** Saves the next edit, and returns the class it added. */
	const edit = async () => {
		const { content, added } = edits.next();
		await opened.save(path, content);
		return added;
	};

	await opened.build();
	const added = await edit();
	const probed = await opened.build();
	if (probed.css === null || !hasRuleFor(probed.css, added)) {
		throw new Error(
			`${engine.id}: the ${tier} rebuild did not emit a rule for ${added} — its incremental ` +
				"path is serving a stale result, and anything measured over it would be a lie.",
		);
	}
	return {
		build: opened.build,
		edit: async () => {
			await edit();
		},
		scan: "scan" in opened ? opened.scan : undefined,
		close: async () => {
			await opened.save(path, EDIT_TARGET.baseline);
		},
	};
}
