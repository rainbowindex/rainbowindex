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
 * only a test reads are listed below, exactly, in three kinds. A knob or a
 * reset a test has to read — a budget it fills, a cache it clears between
 * cases — is allowed, with the reason. So is a production rule a test reads
 * instead of restating it: a copy of the rule in the test would pass on its
 * own after the rule changed. Anything else is a migration still to make, so
 * that list only shrinks: test the value through its public caller, and drop
 * the `export`. Types are left out: a type a signature names is exported so
 * the signature can be written down.
 *
 * Both sides are read with the compiler's parser: what a module publishes
 * (helpers/exports.ts' `localExports`), and which names each import,
 * re-export, namespace read and dynamic import takes (the shared import graph,
 * helpers/checkout/module-graph.ts' `namesReadBy`).
 */

import { describe, it } from "vitest";
import { localExports } from "../../scripts/lib/exports.mjs";
import { namesReadBy, underSrc } from "../helpers/checkout/module-graph.js";
import { holdRule } from "../helpers/checkout/policy.js";
import { readRepoFile, repoFiles, sourceFiles } from "../helpers/checkout/repo.js";

/** Values a test has to read, each `module#name` from `src/`: a knob it measures, or a reset between cases. */
const TEST_KNOBS = [
	{
		where: "project/node/project.ts#createProjectShelf",
		why: "the shelf a test reads a project through as a new process would",
	},
	{
		where: "scanner/package-discovery.ts#createSafelistDiscoveries",
		why: "the discovery memo a test keeps its own results in",
	},
	{ where: "scanner/sources.ts#MAX_INLINE_SOURCE_SIZE", why: "the budget the sources test passes" },
	{
		where: "theme/color/contrast.ts#DEFAULT_PALETTE_CONTRAST_LC",
		why: "the default the contrast test measures",
	},
	{
		where: "theme/tokens/functions.ts#MAX_CSS_FUNCTION_DEPTH",
		why: "the depth the functions test nests past",
	},
	{
		where: "utilities/custom.ts#MAX_CUSTOM_APPLY_DEPTH",
		why: "the depth the theme-snapshot test chains past",
	},
	{
		where: "vocabulary/groups.ts#MAX_EXPANSION_GROWTH",
		why: "the budget RI-1408 is measured by",
	},
	{
		where: "vocabulary/groups.ts#MAX_EXPANSION_INPUT_LENGTH",
		why: "the budget RI-1407 is measured by",
	},
	{
		where: "vocabulary/groups.ts#MAX_VARIANT_GROUP_DEPTH",
		why: "the depth RI-1409 is measured by",
	},
	{ where: "sink.ts#ADVICE_BUDGET_SPENT", why: "the notice the sink's budget test reads" },
	{ where: "sink.ts#LIMIT_REACHED", why: "the notice the sink's budget test reads" },
	{ where: "sink.ts#MAX_DIAGNOSTICS", why: "the budget the sink test fills" },
	{ where: "merge/published.ts#RI_CACHE_MAX", why: "the bound the ri() cache test fills past" },
	{
		where: "merge/published.ts#createPublication",
		why: "the publication a test publishes to, caches in and warns through instead of the process's",
	},
	{
		where: "merge/index.ts#mergeThrough",
		why: "the default ri() and createRi() of a test's own publication",
	},
	{
		where: "engine/class-entry.ts#CLASS_COMPILE_MEMO_CAP",
		why: "the bound the class memo test fills past",
	},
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
		keys: ["theme/color/color-text.ts#cssColorToSrgba"],
	},
	{
		// The path normaliser, which every path reader runs and only the paths
		// test still calls by name.
		to: "the paths test, through `joinPath`, `parentPath` and `ancestors`",
		keys: ["paths.ts#normalizePath"],
	},
];

/**
 * Production rules a test reads instead of restating them, each `module#name`
 * from `src/`, with the test that reads it: the expectation follows the rule.
 */
const TEST_READS = [
	{
		where: "cascade/ordering.ts#compareVariantOrders",
		why: "the ordering suites compare variant orders with the cascade's own comparator",
	},
	{
		where: "scanner/sources.ts#resolveSourceFilesAsync",
		why: "the scanner and Vite suites read the file list a scan resolves, without reading the files; production reads it through readSourceFiles and scanSources",
	},
	{
		where: "diagnostics.ts#docsOriginOf",
		why: "diagnostics.test.ts reads what an `RI_DOCS_ORIGIN` value means with the module's own rule, which the module reads once",
	},
	{
		where: "cascade/variant-tiers.ts#VARIANT_TIERS",
		why: "ordering.test.ts holds every name the table ranks to a variant that answers to it, and every fixed variant to a row",
	},
	{
		where: "compile/assembly.ts#utilitiesCSS",
		why: "helpers/engine/rules.ts' rulesOf reads the utilities section as the build joins it",
	},
	{
		where: "merge/claim-codec.ts#readNamespacedClaim",
		why: "merge/claim-reading.ts decodes a `~family:property` claim with the codec's own reader",
	},
	{
		where: "scanner/candidates.ts#isAuthoredOrigin",
		why: "origins.test.ts builds each row's authored classes from the scanner's own rule",
	},
	{
		where: "theme/tokens/token-refs.ts#DEMAND_FAMILIES",
		why: "token-layer.test.ts' order table has a row for each family the compile records a usage set for",
	},
	{
		where: "utilities/roots/types.ts#isLadderReading",
		why: "helpers/engine/roots.ts' everyLadder picks the ladders with the registry's own test",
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
	/** Each value a module under `src/` exports, as `src/module#name`. */
	const keys = sourceFiles()
		.filter((file) => !file.endsWith(".d.ts") && !file.startsWith("src/entries/"))
		.flatMap((file) =>
			localExports(readRepoFile(file), file).values.map((name) => `${file}#${name}`),
		);
	const tests = new Set(repoFiles(TESTS));
	const used = namesReadBy(repoFiles(READERS).filter((file) => !tests.has(file)));
	const tested = namesReadBy([...tests]);
	/** Each key `keep` admits, as a hit named `module#name` under `src/`. */
	const hits = (keep: (key: string) => boolean) =>
		keys.filter(keep).map((key) => ({ where: underSrc(key) }));

	it("is read by something, each value of it", () => {
		holdRule(
			hits((key) => !used.has(key) && !tested.has(key)),
			{},
			"read it, or drop the `export`",
		);
	});

	it("is read by more than its tests, but for the values still pending", () => {
		holdRule(
			hits((key) => !used.has(key) && tested.has(key)),
			{
				allowed: [...TEST_KNOBS, ...TEST_READS],
				pending: TEST_ONLY.flatMap(({ to, keys }) =>
					keys.map((where) => ({ where, count: 1, to })),
				),
			},
			"test it through its public caller, and drop the `export`",
		);
	});
});
