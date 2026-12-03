// @ts-check

/**
 * rainbowindex adapter — the engine under test.
 *
 * Loaded through the package's public entry points (`rainbowindex` and
 * `rainbowindex/editor`) rather than through `src/`, so the harness measures
 * the built artifact a user installs, not the TypeScript sources.
 */

import postcss from "postcss";
import plugin, { compileProject } from "rainbowindex";
import { extractClassCandidates } from "rainbowindex/editor";

/** @typedef {import("./index.mjs").Setup} Setup */

/**
 * @param {Pick<Setup, "configText" | "configPath">} setup
 * @returns {Promise<import("./index.mjs").LibraryEngine>}
 */
export async function createEngine({ configText, configPath }) {
	return {
		/** compileProject re-scans every source each call; that is its rebuild path. */
		async build(sources) {
			const result = await compileProject({ css: configText, cssPath: configPath, sources });
			return { css: result.css };
		},
		/** Extraction only — no theme assembly, no CSS generation. */
		scan(sources) {
			for (const source of sources) extractClassCandidates(source);
		},
	};
}

/**
 * The watched-rebuild variant: the surface a dev server actually runs.
 *
 * `createEngine` above drives `compileProject`, the headless in-memory entry,
 * which re-extracts every source on every call — its own comment says so. No
 * shipped surface works that way. The CLI, the PostCSS plugin and the Vite
 * plugin all reach the compiler through `compileScannedProject`, which keeps a
 * per-file scan cache validated on mtime and size, so a rebuild re-reads only
 * the files that changed and re-folds only their classes into the class union.
 * This adapter is that path, entered the way a user enters it:
 * `postcss([rainbowindex()])` over the CSS entry, with the tree on disk.
 *
 * It is an upper bound on what watch mode pays, not a floor. `rainbowindex
 * --watch` and the Vite plugin attach their watcher to the scan cache
 * (`attachWatcher`, `src/scanner/scan-cache.ts`), which trades the per-file
 * `stat()` for a watcher event on every file the watcher covers — a stat per
 * file in the tree that this adapter still performs. That function is not
 * public, so the harness does not arm it; the real number is below what this
 * reports.
 *
 * @param {Pick<Setup, "configText" | "configPath" | "dir">} setup
 * @returns {Promise<import("./index.mjs").WatchedEngine>}
 */
export async function createWatchedEngine({ configText, configPath, dir }) {
	const processor = postcss([plugin({ cwd: dir })]);

	// No `changed`: this path scans the filesystem, and finds the edit there.
	return {
		async build() {
			const result = await processor.process(configText, { from: configPath });
			return { css: result.css };
		},
	};
}
