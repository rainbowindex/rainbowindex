// @ts-check

/**
 * Tailwind parity check.
 *
 * Asks Tailwind v4 for its own complete class list — 23,000-odd names, straight
 * from the design system that powers its IntelliSense — renders every one, and
 * reports which of them rainbowindex does not implement. This is the honest
 * version of "works with Tailwind classes": not a hand-written sample, but the
 * whole surface, recomputed on demand.
 *
 *   pnpm bench:parity              # summary + grouped gaps
 *   pnpm bench:parity --list       # every missing class, one per line
 *   pnpm bench:parity --json       # write the full report to results/parity.json
 *   pnpm bench:parity --min=100    # exit 1 if parity is below the floor
 */

import { join } from "node:path";
import * as tw from "@tailwindcss/node";
import { compileProject } from "rainbowindex";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { isMain } from "../../scripts/lib/repo.mjs";
import { flag, number, readArgs } from "./cli.mjs";
import { ENGINES, engineVersion } from "./engines/index.mjs";
import { asJson, percent, thousands } from "./format.mjs";
import { PARITY, writeResults } from "./results.mjs";
import { BENCH_ROOT, SOURCE_GLOB } from "./tree.mjs";

/**
 * Classes Tailwind renders but leaves out of `getClassList()` — the legacy
 * chain-enabling statics. IntelliSense hides them; they are still real classes
 * a migrating codebase will contain, so the sweep has to ask for them by name.
 */
const UNLISTED = Object.freeze(["transform", "filter", "backdrop-filter", "filter-none"]);

/**
 * Missing classes counted by family, largest first, so a family shows as a
 * family. A class's family is the first two dash-separated segments of its
 * name, a leading `-` left out.
 *
 * @param {readonly string[]} missing
 * @returns {[family: string, count: number][]}
 */
export function gapsByFamily(missing) {
	/** @type {Map<string, number>} */
	const counts = new Map();
	for (const name of missing) {
		const family = name.replace(/^-/, "").split("-").slice(0, 2).join("-");
		counts.set(family, (counts.get(family) ?? 0) + 1);
	}
	return [...counts].sort((a, b) => b[1] - a[1]);
}

/**
 * Every class Tailwind renders, and those of them rainbowindex emits no rule
 * for.
 *
 * @returns {Promise<{ names: string[]; missing: string[] }>}
 */
export async function sweep() {
	const designSystem = await tw.__unstable__loadDesignSystem(`@import "tailwindcss";`, {
		base: BENCH_ROOT,
	});

	const listed = designSystem.getClassList().map(([/** @type {string} */ name]) => name);
	const candidates = [...new Set([...listed, ...UNLISTED])];
	// A name Tailwind lists but cannot render is not a class anyone can use, so it
	// is not a gap either. Ask Tailwind to render each and keep what comes back.
	const rendered = designSystem.candidatesToCss(candidates);
	const names = candidates.filter((_, i) => rendered[i]);

	// One build, not one per class: rainbowindex assembles the whole theme on every
	// compileProject call, and 23,000 of those would take an hour to say the same
	// thing. The entry is the one the timed run compiles, as if it sat in this
	// package — `cssPath` is where its `@import` resolves from, and nothing reads
	// the file itself.
	const result = await compileProject({
		css: ENGINES.rainbowindex.config.content(SOURCE_GLOB),
		cssPath: join(BENCH_ROOT, "parity-entry.css"),
		classNames: names,
	});

	return { names, missing: names.filter((name) => !hasRuleFor(result.css, name)) };
}

async function main() {
	const options = readArgs({ list: flag(false), json: flag(false), min: number(undefined) });

	const { names, missing } = await sweep();
	const implemented = names.length - missing.length;
	const parity = (100 * implemented) / names.length;
	const groups = gapsByFamily(missing);

	console.log(
		`Tailwind v${engineVersion("tailwind")} classes rendered: ${thousands(names.length)}`,
	);
	console.log(`rainbowindex implements:  ${thousands(implemented)}`);
	console.log(`missing:                  ${thousands(missing.length)}`);
	console.log(`parity:                   ${percent(implemented, names.length, 2)}`);
	console.log("");
	console.log("gaps by family:");
	for (const [family, count] of groups) {
		console.log(`  ${String(count).padStart(4)}  ${family}`);
	}

	// A floor, not a target: the number only moves when someone changes the engine
	// or Tailwind ships a new class, and both are worth a red build. Raise it when
	// parity improves so a later regression cannot hide under the old floor.
	if (options.min !== undefined && parity < options.min) {
		console.error(
			`\nparity ${percent(implemented, names.length, 2)} is below the --min floor of ${options.min}%. ` +
				`${missing.length} classes missing; run with --list to see them.`,
		);
		process.exitCode = 1;
	}

	if (options.list) {
		console.log("");
		for (const name of missing) console.log(name);
	}

	if (options.json) {
		const written = await writeResults({
			[PARITY]: asJson({
				total: names.length,
				implemented,
				missing,
				groups: Object.fromEntries(groups),
			}),
		});
		console.log(`\nwritten: ${written.join(", ")}`);
	}
}

if (isMain(import.meta.url)) await main();
