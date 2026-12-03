// @ts-check

/**
 * Tailwind CSS v4 adapter.
 *
 * Uses the same two packages `@tailwindcss/cli` itself uses: `@tailwindcss/node`
 * for the compiler and `@tailwindcss/oxide` for the scanner. `build()` is given
 * the full candidate list every time, which is what the CLI does on a rebuild —
 * the compiler caches the candidates it has already seen.
 */

import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

/** @typedef {import("./index.mjs").Setup} Setup */

/**
 * Oxide wants an extension, not a path.
 *
 * @param {string} path
 */
function extensionOf(path) {
	const dot = path.lastIndexOf(".");
	return dot === -1 ? "html" : path.slice(dot + 1);
}

/**
 * The compiler every tier builds with, from the CSS entry.
 *
 * @param {Pick<Setup, "configText" | "dir">} setup
 */
function openCompiler({ configText, dir }) {
	return compile(configText, { base: dir, onDependency() {} });
}

/**
 * @param {Pick<Setup, "configText" | "dir">} setup
 * @returns {Promise<import("./index.mjs").LibraryEngine>}
 */
export async function createEngine(setup) {
	const compiler = await openCompiler(setup);

	/** @param {readonly import("./index.mjs").Source[]} sources */
	function candidatesIn(sources) {
		// A fresh Scanner per call: the scanner is stateful and returns only
		// candidates it has not seen, so reusing one would make every rebuild
		// after the first report zero work.
		const scanner = new Scanner({});
		return scanner.scanFiles(
			sources.map((s) => ({ content: s.content, extension: extensionOf(s.path) })),
		);
	}

	return {
		async build(sources) {
			return { css: compiler.build(candidatesIn(sources)) };
		},
		scan(sources) {
			candidatesIn(sources);
		},
	};
}

/**
 * The watched-rebuild variant, modelled on `@tailwindcss/cli`'s own watch loop.
 *
 * Its incremental branch does three things this adapter reproduces: it keeps
 * one `Scanner` alive across rebuilds, it calls `scanFiles()` with only the
 * files the watcher reported, and — because the scanner is stateful and yields
 * only candidates it has not returned before — it skips `compiler.build()`
 * entirely when an edit introduced no new candidate.
 *
 * That last branch is why `createEngine` above builds a fresh Scanner per call:
 * a reused one would report zero work on every rebuild after the first, and the
 * unchanged-rebuild column would read 0 ms for reasons that have nothing to do
 * with how fast Tailwind is. Here it is the correct model, because the scenario
 * feeds a genuinely new class on every iteration.
 *
 * @param {Pick<Setup, "configText" | "dir">} setup
 * @returns {Promise<import("./index.mjs").WatchedEngine>}
 */
export async function createWatchedEngine(setup) {
	const compiler = await openCompiler(setup);
	// The compiler resolves `@source` into the glob list its CLI hands the
	// scanner; taking it from there rather than re-deriving it keeps this
	// adapter pointed at exactly the files the entry names.
	const scanner = new Scanner({
		sources: compiler.sources.map((s) => ({ ...s, negated: s.negated ?? false })),
	});

	/**
	 * Files the watcher has reported since the last build.
	 *
	 * @type {{ file: string; extension: string }[]}
	 */
	let changed = [];

	return {
		async build() {
			// First call: no watcher events yet, so this is the initial full scan
			// the CLI does before it starts watching.
			const candidates = changed.length === 0 ? scanner.scan() : scanner.scanFiles(changed);
			changed = [];
			// The CLI returns without building when nothing new turned up.
			if (candidates.length === 0) return { css: null };
			return { css: compiler.build(candidates) };
		},
		changed(path) {
			changed.push({ file: path, extension: extensionOf(path) });
		},
	};
}
