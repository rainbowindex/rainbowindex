// @ts-check

/**
 * Seeded fixture generator.
 *
 * Produces a tree of source files with a realistic class distribution, so the
 * engines are timed on markup shaped like an application rather than on a flat
 * list of every utility exactly once. Generation is deterministic in the seed
 * and cached: a tree whose manifest already matches is left alone, so repeat
 * runs measure the engines and not the filesystem. `tree.mjs` reads what this
 * writes.
 *
 *   node src/fixtures.mjs                      # the default sizes, 1k and 10k
 *   node src/fixtures.mjs --sizes=50k          # one size; `node src/fixtures.mjs 50k` too
 *   node src/fixtures.mjs --force --sizes=1k   # regenerate it whatever its manifest says
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isMain } from "../../scripts/lib/repo.mjs";
import { readOptions, sizesOption } from "./cli.mjs";
import { ENGINES } from "./engines/index.mjs";
import { between, mulberry32, pick, pickZipf } from "./prng.mjs";
import { asJson } from "./results.mjs";
import {
	BENCH_ROOT,
	EDIT_TARGET,
	inBatches,
	MANIFEST,
	readManifest,
	SIZES,
	SOURCE_EXTENSIONS,
	SOURCE_GLOB,
} from "./tree.mjs";
import { ARBITRARY, BASE_UTILITIES, VARIANTS } from "./vocabulary.mjs";

/** @typedef {import("./tree.mjs").Manifest} Manifest */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

const SEED = 0x5eed;

/**
 * The modules whose text decides what a tree holds. A tree is keyed on their
 * hash, so changing any of them regenerates it.
 */
const GENERATOR_INPUTS = ["./fixtures.mjs", "./tree.mjs", "./vocabulary.mjs", "./prng.mjs"];

// ---------------------------------------------------------------------------
// Drawing classes
// ---------------------------------------------------------------------------

/** @param {() => number} rand */
function drawClass(rand) {
	const roll = rand();
	if (roll < 0.03) return pick(rand, ARBITRARY);
	const base = pickZipf(rand, BASE_UTILITIES);
	if (roll < 0.28) {
		const variant = pickZipf(rand, VARIANTS);
		// A tenth of variant uses stack two, which is where composition costs show.
		// The outer draw is nudged off a collision: `focus:focus:x` is legal but
		// degenerate, and every engine dedupes it before it reaches the compiler.
		if (rand() < 0.1) {
			const outer = pickZipf(rand, VARIANTS);
			if (outer !== variant) return `${outer}:${variant}:${base}`;
			return `${VARIANTS[(VARIANTS.indexOf(variant) + 1) % VARIANTS.length]}:${variant}:${base}`;
		}
		return `${variant}:${base}`;
	}
	return base;
}

/**
 * The class strings one tree is written with, drawn from `rand`, and every
 * distinct class drawn so far, in emission order. `drawn` is the harness's
 * ground truth: coverage is measured against what the fixtures actually
 * contain, not against any one engine's idea of what is in them, so an engine
 * whose scanner misses a shape shows up as lower coverage rather than as a
 * smaller denominator.
 *
 * @param {() => number} rand
 */
function classDraws(rand) {
	/** @type {Set<string>} */
	const drawn = new Set();
	/**
	 * One class string: a Zipf draw over the vocabulary, with a variant prefix a
	 * quarter of the time and an arbitrary value occasionally.
	 */
	const one = () => {
		const cls = drawClass(rand);
		drawn.add(cls);
		return cls;
	};
	return {
		rand,
		drawn,
		one,
		/** A class attribute's worth: two to six classes. */
		attr() {
			const count = between(rand, 2, 6);
			/** @type {string[]} */
			const classes = [];
			for (let i = 0; i < count; i++) classes.push(one());
			return classes.join(" ");
		},
	};
}

/** @typedef {ReturnType<typeof classDraws>} Draws */

// ---------------------------------------------------------------------------
// The files
// ---------------------------------------------------------------------------

const TAGS = Object.freeze(["div", "span", "section", "article", "button", "li", "p", "header"]);

/**
 * A JSX `className` that is an expression rather than a string — the shapes a
 * scanner has to look inside — or null for a plain string, which is most of
 * them.
 *
 * @param {Draws} draw
 * @param {number} roll
 * @returns {string | null}
 */
function dynamicClassName({ attr, one }, roll) {
	// A conditional expression — two class strings on one attribute.
	if (roll < 0.12) return `{open ? "${attr()}" : "${attr()}"}`;
	// A clsx()-style helper call, the shape a scanner must look inside.
	if (roll < 0.22) return `{clsx("${attr()}", open && "${attr()}")}`;
	// A template literal.
	if (roll < 0.28) return `{\`${attr()} \${open ? "${one()}" : ""}\`}`;
	return null;
}

/**
 * A kind of source file: how often it is drawn, how many rows it has, and how
 * it is written. `renderFile` draws in one order for every kind (the row count,
 * the head, then each row's tag and contents), so the tree is the same for the
 * seed.
 *
 * @typedef {object} Kind
 * @property {number} weight
 * @property {readonly [number, number]} rows The fewest and the most.
 * @property {(draw: Draws, index: number) => string[]} head
 * @property {(draw: Draws, tag: string, row: number, index: number) => string[]} row
 * @property {readonly string[]} tail
 */

/** @type {Readonly<Record<(typeof SOURCE_EXTENSIONS)[number], Kind>>} */
const KINDS = Object.freeze({
	tsx: {
		weight: 60,
		rows: [6, 20],
		head: ({ attr }, index) => [
			`import { useState } from "react";`,
			``,
			`export function Component${index}({ items }: { items: string[] }) {`,
			`\tconst [open, setOpen] = useState(false);`,
			`\treturn (`,
			`\t\t<div className="${attr()}">`,
		],
		row(draw, tag, row) {
			const className = dynamicClassName(draw, draw.rand());
			if (className === null) {
				return [`\t\t\t<${tag} className="${draw.attr()}">{items[${row}]}</${tag}>`];
			}
			return [
				`\t\t\t<${tag} className=${className}>`,
				`\t\t\t\t{items[${row}]}`,
				`\t\t\t</${tag}>`,
			];
		},
		tail: [`\t\t</div>`, `\t);`, `}`, ``],
	},
	html: {
		weight: 15,
		rows: [6, 20],
		head: ({ attr }, index) => [`<section class="${attr()}" id="s${index}">`],
		row: ({ attr }, tag, row) => [`\t<${tag} class="${attr()}">row ${row}</${tag}>`],
		tail: [`</section>`, ``],
	},
	vue: {
		weight: 15,
		rows: [5, 16],
		head: ({ attr }) => [
			`<script setup lang="ts">`,
			`import { ref } from "vue";`,
			`const open = ref(false);`,
			`const cls = "${attr()}";`,
			`</script>`,
			``,
			`<template>`,
			`\t<div :class="cls" class="${attr()}">`,
		],
		row: ({ attr }, tag, row, index) => [
			`\t\t<${tag} class="${attr()}">item ${index}-${row}</${tag}>`,
		],
		tail: [`\t</div>`, `</template>`, ``],
	},
	svelte: {
		weight: 10,
		rows: [5, 16],
		head: ({ attr }) => [
			`<script lang="ts">`,
			`\texport let items: string[] = [];`,
			`</script>`,
			``,
			`<div class="${attr()}">`,
		],
		row: ({ attr }, tag, row, index) => [
			`\t<${tag} class="${attr()}">{items[${row}] ?? "${index}"}</${tag}>`,
		],
		tail: [`</div>`, ``],
	},
});

/**
 * @param {Kind} kind
 * @param {Draws} draw
 * @param {number} index
 */
function renderFile(kind, draw, index) {
	const rows = between(draw.rand, ...kind.rows);
	const lines = kind.head(draw, index);
	for (let row = 0; row < rows; row++) {
		lines.push(...kind.row(draw, pick(draw.rand, TAGS), row, index));
	}
	lines.push(...kind.tail);
	return lines.join("\n");
}

const TOTAL_WEIGHT = SOURCE_EXTENSIONS.reduce((sum, ext) => sum + KINDS[ext].weight, 0);

/** @param {() => number} rand */
function pickExtension(rand) {
	let roll = rand() * TOTAL_WEIGHT;
	for (const ext of SOURCE_EXTENSIONS) {
		roll -= KINDS[ext].weight;
		if (roll < 0) return ext;
	}
	return SOURCE_EXTENSIONS[SOURCE_EXTENSIONS.length - 1];
}

/** Fan out over subdirectories: 50k files in one directory is a filesystem
 *  benchmark, not a compiler one. */
const FILES_PER_DIR = 200;

/** @param {number} index */
const moduleDir = (index) => `mod${String(Math.floor(index / FILES_PER_DIR)).padStart(4, "0")}`;

// ---------------------------------------------------------------------------
// Generating a tree
// ---------------------------------------------------------------------------

/** The hash a tree is keyed on, of the modules that decide what it holds. */
async function generatorKey() {
	const hash = createHash("sha256");
	for (const input of GENERATOR_INPUTS) {
		hash.update(await readFile(new URL(input, import.meta.url)));
	}
	return hash.digest("hex");
}

/**
 * Writes a tree's manifest, which `readManifest` reads back.
 *
 * @param {string} dir
 * @param {Manifest} manifest
 */
async function writeManifest(dir, manifest) {
	await writeFile(join(dir, MANIFEST), asJson(manifest));
}

/**
 * Writes a whole tree into `dir`, replacing whatever is there. The drawn files
 * take every slot but the last, which is the edit target's, so a tree holds
 * `count` files.
 *
 * @param {string} dir
 * @param {number} count
 * @param {string} generator The key the manifest records.
 */
async function generate(dir, count, generator) {
	await rm(dir, { recursive: true, force: true });
	for (let first = 0; first < count; first += FILES_PER_DIR) {
		await mkdir(join(dir, "src", moduleDir(first)), { recursive: true });
	}

	const draw = classDraws(mulberry32(SEED));
	const files = Array.from({ length: count - 1 }, (_, index) => {
		const ext = pickExtension(draw.rand);
		return {
			path: join(dir, "src", moduleDir(index), `File${String(index).padStart(5, "0")}.${ext}`),
			content: renderFile(KINDS[ext], draw, index),
		};
	});
	await inBatches(files, 256, ({ path, content }) => writeFile(path, content));

	const classes = [...new Set([...draw.drawn, ...EDIT_TARGET.classes])].sort();
	// Written last: a manifest says the tree beside it is whole.
	await writeManifest(dir, { generator, seed: SEED, count, classes });
}

/**
 * Generate or reuse the tree at `dir`, then write the files a run must find as
 * they are defined here: each engine's entry, and the edit target's baseline.
 *
 * @param {string} dir
 * @param {number} count
 * @param {{ force?: boolean }} [options] `force` regenerates a tree whose
 *   manifest matches.
 * @returns {Promise<boolean>} Whether the tree was generated.
 */
export async function prepareTree(dir, count, { force = false } = {}) {
	const key = await generatorKey();
	// Absent or half-written, a manifest matches nothing and the tree is rebuilt.
	const have = await readManifest(dir);
	const generated = force || have?.generator !== key || have.count !== count;
	if (generated) await generate(dir, count, key);

	for (const { config } of Object.values(ENGINES)) {
		await writeFile(join(dir, config.name), config.content(SOURCE_GLOB));
	}
	await writeFile(join(dir, EDIT_TARGET.path), EDIT_TARGET.baseline);
	return generated;
}

/**
 * The fixture tree for one size, ready to read.
 *
 * @param {SizeId} size
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ dir: string, files: number, generated: boolean }>}
 */
export async function ensureFixtures(size, options) {
	const files = SIZES[size];
	const dir = join(BENCH_ROOT, "fixtures", size);
	return { dir, files, generated: await prepareTree(dir, files, options) };
}

/**
 * Generates the sizes asked for, ahead of a run. They are `--sizes`, as every
 * entry point takes them, or the same list given as positionals.
 */
async function main() {
	const { values, positionals } = readOptions(
		{ force: { type: "boolean", default: false }, sizes: { type: "string" } },
		{ positionals: true },
	);
	if (positionals.length > 0 && values.sizes !== undefined) {
		throw new Error("give the sizes as --sizes or as positionals, not both");
	}
	const sizes = sizesOption(positionals.length > 0 ? positionals.join(",") : values.sizes);
	for (const size of sizes) {
		const result = await ensureFixtures(size, { force: values.force });
		console.log(
			`${size}: ${result.files} files ${result.generated ? "generated" : "cached"} in ${result.dir}`,
		);
	}
}

if (isMain(import.meta.url)) await main();
