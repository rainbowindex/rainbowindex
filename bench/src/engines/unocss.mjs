// @ts-check

/**
 * UnoCSS adapter, configured by `unoConfig()` (`./unocss.config.mjs`), the
 * configuration the CLI tier's `uno.config.mjs` imports too.
 *
 * UnoCSS core has no filesystem scanner of its own (`@unocss/cli` globs and
 * reads, then hands content to the generator), so `scan()` here calls the
 * public `applyExtractors`, which is the same code path `generate()` runs.
 */

import { createGenerator } from "@unocss/core";
import { unoConfig } from "./unocss.config.mjs";

/** @typedef {import("./index.mjs").Setup} Setup */
/** @typedef {import("@unocss/core").UnoGenerator} UnoGenerator */

/** What every tier asks the generator for: the preflights, unminified. */
const GENERATE = Object.freeze({ preflights: true, minify: false });

/**
 * Folds every token of each source into `tokens`, one extraction per file —
 * the loop `@unocss/cli` and the Vite plugin run before `generate`.
 *
 * @param {UnoGenerator} uno
 * @param {readonly import("./index.mjs").Source[]} sources
 * @param {Set<string>} tokens
 */
async function foldTokens(uno, sources, tokens) {
	for (const source of sources) {
		for (const token of await uno.applyExtractors(source.content, source.path)) tokens.add(token);
	}
	return tokens;
}

/**
 * @returns {Promise<import("./index.mjs").LibraryEngine>}
 */
export async function createEngine() {
	const uno = await createGenerator(unoConfig());

	return {
		async build(sources) {
			const tokens = await foldTokens(uno, sources, new Set());
			const result = await uno.generate(tokens, GENERATE);
			return { css: result.css };
		},
		async scan(sources) {
			for (const source of sources) await uno.applyExtractors(source.content, source.path);
		},
	};
}

/**
 * The watched-rebuild variant, modelled on `@unocss/vite`'s module handling.
 *
 * The Vite plugin extracts tokens per module and holds the union across
 * rebuilds, so an edit re-extracts one file rather than the tree. It never
 * retires a token an edit removed — a class that has been seen stays in the
 * set for the life of the process — and this adapter keeps that behaviour,
 * because dropping it would make the union smaller than the plugin's and the
 * generate step correspondingly cheaper.
 *
 * @param {Pick<Setup, "sources">} setup
 * @returns {Promise<import("./index.mjs").WatchedEngine>}
 */
export async function createWatchedEngine(setup) {
	const uno = await createGenerator(unoConfig());

	/**
	 * The running union, added to but never pruned — the plugin's semantics.
	 *
	 * @type {Set<string>}
	 */
	const tokens = new Set();
	/**
	 * Files whose tokens have not been folded in yet.
	 *
	 * @type {import("./index.mjs").Source[]}
	 */
	let pending = [...setup.sources];

	return {
		async build() {
			await foldTokens(uno, pending, tokens);
			pending = [];
			const result = await uno.generate(tokens, GENERATE);
			return { css: result.css };
		},
		changed(path, content) {
			pending.push({ path, content });
		},
	};
}
