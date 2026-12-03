/**
 * What a module exports is what something else reads. An export
 * that nothing reads, or that only a test reads, widens what looks like a
 * contract: a reader takes it for one, and `public-api.txt` would freeze it
 * at 1.0 once an entry re-exports it.
 *
 * Every value a module under `src/` exports is read by another module of the
 * engine or by its tooling: `scripts/`, `bench/` and the examples. The site
 * and the extension read the engine by package name, so what they read is
 * what an entry re-exports, which counts here as the entry's read. The values
 * only a test reads are listed below, exactly, in two kinds. A knob or a reset a
 * test has to read — a budget it fills, a cache it clears between cases — is
 * allowed, with the reason. Anything else is a migration still to make, so
 * that list only shrinks: test the value through its public caller, and drop
 * the `export`. Types are left out: a type a signature names is exported so
 * the signature can be written down.
 *
 * Both sides are read with the compiler's parser: what a module publishes
 * (scripts/lib/exports.mjs), and which names each import, re-export,
 * namespace read and dynamic import takes (the shared import graph,
 * helpers/repo.ts' `moduleGraph`).
 */

import { describe, it } from "vitest";
import { localExports } from "../../scripts/lib/exports.mjs";
import { holdRule } from "../helpers/policy.js";
import { moduleGraph, readRepoFile, repoFiles, sourceFiles, underSrc } from "../helpers/repo.js";

/** Values a test has to read, each `module#name` from `src/`: a knob it measures, or a reset between cases. */
const TEST_KNOBS = [
	{ where: "project/project.ts#forgetProjects", why: "the per-test reset of the project memo" },
	{
		where: "scanner/package-discovery.ts#resetSafelistDiscoveryCache",
		why: "the per-test reset of the discovery cache",
	},
	{ where: "scanner/scan-cache.ts#MAX_FILE_SIZE", why: "the budget the scan-cache test passes" },
	{ where: "scanner/sources.ts#MAX_INLINE_SOURCE_SIZE", why: "the budget the sources test passes" },
	{
		where: "theme/contrast.ts#DEFAULT_PALETTE_CONTRAST_LC",
		why: "the default the contrast test measures",
	},
	{
		where: "theme/functions.ts#MAX_CSS_FUNCTION_DEPTH",
		why: "the depth the functions test nests past",
	},
	{
		where: "directives/variant-groups.ts#MAX_EXPANSION_GROWTH",
		why: "the budget RI-1408 is measured by",
	},
	{
		where: "directives/variant-groups.ts#MAX_EXPANSION_INPUT_LENGTH",
		why: "the budget RI-1407 is measured by",
	},
	{
		where: "directives/variant-groups.ts#MAX_VARIANT_GROUP_DEPTH",
		why: "the depth RI-1409 is measured by",
	},
	{ where: "sink.ts#ADVICE_BUDGET_SPENT", why: "the notice the sink's budget test reads" },
	{ where: "sink.ts#LIMIT_REACHED", why: "the notice the sink's budget test reads" },
	{ where: "sink.ts#MAX_DIAGNOSTICS", why: "the budget the sink test fills" },
];

/**
 * Values only a test reads that are not knobs, each `module#name` from `src/`,
 * with what their move waits on: no public caller reaches what the test pins
 * yet.
 */
const TEST_ONLY: ReadonlyArray<{ readonly to: string; readonly keys: readonly string[] }> = [
	{
		// The shipped-theme audit measures a colour with its alpha; no reader in
		// the engine needs the alpha yet.
		to: "a swatch that carries a colour's alpha, read through it",
		keys: ["theme/color-text.ts#cssColorToSrgba"],
	},
];

/** A test's own files: the suites and their helpers. */
const TESTS = ["__tests__/**/*.ts"];

/** What reads the engine besides its tests: itself, its tooling, the examples. */
const READERS = ["src/**/*.ts", "scripts/**/*.mjs", "bench/**/*.mjs", "examples/**/*.{ts,tsx,mjs}"];

describe("what the engine exports", () => {
	// A package entry's exports are the package's surface, read by name from
	// outside the checkout and recorded in `public-api.txt`; an entry reads the
	// modules behind it, which is how their exports count as read here.
	const exports = new Map(
		sourceFiles()
			.filter((file) => !file.endsWith(".d.ts") && !file.startsWith("src/entries/"))
			.map((file) => [underSrc(file), localExports(readRepoFile(file), file).values]),
	);

	/** Each `module#name` that `files` read, through every import and re-export form. */
	const readBy = (files: readonly string[]) => {
		const read = new Set<string>();
		for (const { to, names } of moduleGraph(files)) {
			if (to === null || !to.startsWith("src/")) continue;
			const module = underSrc(to);
			const taken = names === "*" ? (exports.get(module) ?? []) : names.map(({ name }) => name);
			for (const name of taken) read.add(`${module}#${name}`);
		}
		return read;
	};
	const tests = new Set(repoFiles(TESTS));
	const used = readBy(repoFiles(READERS).filter((file) => !tests.has(file)));
	const tested = readBy([...tests]);
	const keys = [...exports].flatMap(([module, names]) => names.map((name) => `${module}#${name}`));

	it("is read by something, each value of it", () => {
		holdRule(
			keys.filter((key) => !used.has(key) && !tested.has(key)).map((key) => ({ where: key })),
			{},
			"read it, or drop the `export`",
		);
	});

	it("is read by more than its tests, but for the values still pending", () => {
		holdRule(
			keys.filter((key) => !used.has(key) && tested.has(key)).map((key) => ({ where: key })),
			{
				allowed: TEST_KNOBS,
				pending: TEST_ONLY.flatMap(({ to, keys }) =>
					keys.map((where) => ({ where, count: 1, to })),
				),
			},
			"test it through its public caller, and drop the `export`",
		);
	});
});
