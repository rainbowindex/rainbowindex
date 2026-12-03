// @ts-check

/**
 * A fixture tree once it exists: where trees live, which sizes there are and
 * which a script measures by default, the file the rebuild scenarios edit, the
 * manifest that is the tree's ground truth, and reading a tree back into memory
 * as the `Source`s every engine adapter is handed. `fixtures.mjs` generates them.
 */

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "../../scripts/lib/repo.mjs";

/** The bench package. */
export const BENCH_ROOT = join(ROOT, "bench");

export const SIZES = Object.freeze({
	"1k": 1_000,
	"10k": 10_000,
	"50k": 50_000,
});

/** @typedef {keyof typeof SIZES} SizeId */

/** Every size, smallest first. */
export const SIZE_IDS = /** @type {SizeId[]} */ (Object.keys(SIZES));

/**
 * The sizes a script measures when it is not told which. `50k` is slow to
 * measure, so it is asked for by name.
 *
 * @type {readonly SizeId[]}
 */
export const DEFAULT_SIZES = Object.freeze(["1k", "10k"]);

/** The kinds of source a tree holds. */
export const SOURCE_EXTENSIONS = /** @type {const} */ (["tsx", "html", "vue", "svelte"]);

/** The glob every engine is pointed at, so all of them are timed on one file set. */
export const SOURCE_GLOB = `./src/**/*.{${SOURCE_EXTENSIONS.join(",")}}`;

/** The class the edit target carries in its slot until something edits it. */
const SLOT_BASELINE = "w-[999px]";
const TARGET_ROOT = "flex items-center justify-between gap-2 p-4";
const TARGET_ROWS = Object.freeze([
	"text-sm font-medium",
	"px-3 py-2 rounded-md",
	"text-gray-700 mt-2",
	"block w-full",
	"relative border",
	"grid mb-4",
]);

/** @param {string} slot The class the file carries where edits land. */
function renderEditTarget(slot) {
	return [
		"export function EditTarget({ items }: { items: string[] }) {",
		"\treturn (",
		`\t\t<div className="${slot} ${TARGET_ROOT}">`,
		...TARGET_ROWS.map((classes, i) => `\t\t\t<span className="${classes}">{items[${i}]}</span>`),
		"\t\t</div>",
		"\t);",
		"}",
		"",
	].join("\n");
}

/**
 * The file both rebuild scenarios edit, the same at every size. The generator
 * writes its baseline on every `ensureFixtures`, so an edit left by a run that
 * was killed is gone before the next run reads the tree.
 */
export const EDIT_TARGET = Object.freeze({
	path: "src/edit-target.tsx",
	baseline: renderEditTarget(SLOT_BASELINE),
	render: renderEditTarget,
	/** The baseline's classes, which the tree's ground truth includes. */
	classes: Object.freeze(
		[SLOT_BASELINE, TARGET_ROOT, ...TARGET_ROWS].flatMap((classes) => classes.split(" ")),
	),
});

/**
 * `fn` over `items`, at most `size` at a time and in order, with the results in
 * order. The cap is on open file handles: 50k concurrent opens is an EMFILE,
 * not a benchmark.
 *
 * @template T, R
 * @param {readonly T[]} items
 * @param {number} size
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function inBatches(items, size, fn) {
	/** @type {R[]} */
	const out = [];
	for (let i = 0; i < items.length; i += size) {
		out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
	}
	return out;
}

/**
 * What a generated tree says about itself: the tree's ground truth, written
 * last, so a manifest that reads says the tree beside it is whole.
 *
 * @typedef {object} Manifest
 * @property {string} generator The hash of the modules that generated the tree.
 * @property {number} seed
 * @property {number} count Files in the tree, the edit target's included.
 * @property {string[]} classes Every distinct class the tree holds, sorted.
 */

/** A tree's manifest, beside its `src/`. `fixtures.mjs` writes it. */
export const MANIFEST = "manifest.json";

/**
 * A tree's manifest.
 *
 * @param {string} dir
 * @returns {Promise<Manifest | null>} Null when there is none, or it is half-written.
 */
export async function readManifest(dir) {
	return readFile(join(dir, MANIFEST), "utf8")
		.then((text) => /** @type {Manifest} */ (JSON.parse(text)))
		.catch(() => null);
}

/**
 * The distinct classes a generated tree contains, read back from its manifest.
 *
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function fixtureClasses(dir) {
	const manifest = await readManifest(dir);
	if (manifest === null)
		throw new Error(`no readable ${MANIFEST} in ${dir}: generate the tree first`);
	return manifest.classes;
}

/** @typedef {{ path: string; content: string }} Source One file of a tree, in memory. */

/**
 * A tree's sources, in memory and in path order.
 *
 * The library tier operates on an in-memory source list so it times
 * compilation rather than the filesystem; disk cost is identical for every
 * engine and is measured by the cold scenario, which reads the tree itself.
 *
 * @param {string} fixtureDir
 * @returns {Promise<Source[]>}
 */
export async function loadSources(fixtureDir) {
	const entries = await readdir(join(fixtureDir, "src"), { recursive: true, withFileTypes: true });
	const paths = entries
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name))
		.sort();
	const contents = await inBatches(paths, 256, (path) => readFile(path, "utf8"));
	return paths.map((path, i) => ({ path, content: contents[i] }));
}

/**
 * Total bytes of source the engines are asked to scan.
 *
 * @param {readonly Source[]} sources
 */
export function sourceBytes(sources) {
	let total = 0;
	for (const s of sources) total += Buffer.byteLength(s.content);
	return total;
}
