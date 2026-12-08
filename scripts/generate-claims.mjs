// @ts-check

/**
 * Regenerates the claim tables `ri()` ships, from what the engine emits:
 * `src/merge/static-props.generated.ts`, keyed by a whole class name, and
 * `src/merge/prefix-props.generated.ts`, keyed by a root and one reading of its
 * value.
 *
 * One derivation in two passes. Every static the families declare
 * (utilities/statics.ts) and every whole name a resolver answers is resolved
 * through the engine under the bare theme, and claims what it emits. Then every
 * root is resolved under the probe theme (lib/claims.mjs) with its probes —
 * `rootProbes`, every class the theme enumerates under it, and the modifier
 * shapes below: `readingOf` (merge/resolve.ts) — the function `ri()` runs —
 * says which reading each probe is, and the reading claims the properties its
 * probes emit. A name
 * the first pass claims is never a root's probe, because `ri()` reads it from the
 * static table first. What stays hand-written is only what has to be: the
 * reading selectors, which run in the browser against classes the engine never
 * saw, and the ledgers (claims/ledgers.mjs), the deliberate differences between
 * what a class emits and what it claims, each with its reason.
 *
 * Review the diff before committing. A resolver that starts emitting another
 * property shows up here as a wider claim, which is the point; a claim that
 * moves for no reason you can name in the resolvers is a bug in one of them.
 */

import { CC_HYPHEN } from "../src/chars.js";
import { createThemeSnapshot } from "../src/engine/theme-snapshot.js";
// The table's key, as merge/claim-codec.ts spells it.
import { prefixKey } from "../src/merge/claim-codec.js";
import { readingOf } from "../src/merge/resolve.js";
import { enumerateClassNames } from "../src/utilities/enumerate.js";
import { wholeNamesOf } from "../src/utilities/roots/index.js";
import { STATIC_CLASS_NAMES } from "../src/utilities/statics.js";
import {
	acceptsBareModifier,
	acceptsNegative,
	longestRoot,
	ROOTS,
} from "../src/vocabulary/roots.js";
import { PREFIX_LEDGER, STATIC_LEDGER } from "./claims/ledgers.mjs";
import {
	claimLedger,
	claimTableLines,
	claimTheme,
	emittedProperties,
	groupByClaim,
	probeTheme,
	rootProbes,
} from "./lib/claims.mjs";
import { command, moduleDoc } from "./lib/generated.mjs";
import { constList } from "./lib/layout.mjs";
import { compareCodeUnits } from "./lib/text.mjs";

/** What a root with a modifier and no value is probed with. */
const SLASH_SHAPES = ["/20", "/oklab", "/main"];

// ---------------------------------------------------------------------------
// The static table
// ---------------------------------------------------------------------------

/**
 * What the static pass read out of the engine.
 *
 * @typedef {object} DerivedStatics
 * @property {Map<string, string[]>} claims Name → the properties it claims, by
 *   name in code-unit order, so where a family keeps its statics moves no row.
 * @property {string[]} noNegative Names whose root negates but whose `-`
 *   spelling compiles to nothing.
 */

/**
 * Claim every static and whole name, and find the names whose `-` spelling
 * compiles to nothing.
 *
 * Throws rather than deriving a partial table: a listed static that resolves to
 * nothing and a stale ledger entry (`claimLedger`) are bugs in the ledger or in
 * the resolvers, and a table written around one is wrong in a way `ri()` cannot
 * recover from.
 *
 * @param {ReturnType<typeof claimTheme>} theme
 * @returns {DerivedStatics}
 */
function deriveStatics(theme) {
	const names = [...STATIC_CLASS_NAMES, ...wholeNamesOf("whole")].sort(compareCodeUnits);
	const ledger = claimLedger(STATIC_LEDGER);
	/** @type {Map<string, string[]>} */
	const claims = new Map();
	for (const name of names) {
		const emitted = emittedProperties(theme, name);
		if (emitted === null) {
			throw new Error(`${name} is listed as a static utility but resolves to no declaration`);
		}
		claims.set(name, ledger.claim(name, [emitted]));
	}
	ledger.close();

	// The `-` spelling of a class whose root negates but whose value form has no
	// negative: the sign table admits the root, which is all it can decide, and
	// only a resolver knows the value refuses the sign. Every enumerated class,
	// every bare root and every static is asked, because each is a spelling `ri()`
	// can be handed: `-bg-conic` and `-translate-none` compile to nothing.
	/** @type {Set<string>} */
	const candidates = new Set(enumerateClassNames(theme).classes.map((c) => c.name));
	for (const name of [...ROOTS, ...names]) candidates.add(name);
	/** @type {string[]} */
	const noNegative = [];
	for (const name of [...candidates].sort()) {
		if (!acceptsNegative(name)) continue;
		if (emittedProperties(theme, name) === null) continue;
		if (emittedProperties(theme, `-${name}`) !== null) continue;
		noNegative.push(name);
	}
	return { claims, noNegative };
}

// ---------------------------------------------------------------------------
// The prefix table
// ---------------------------------------------------------------------------

/**
 * What the root pass read out of the engine.
 *
 * @typedef {object} DerivedReadings
 * @property {Map<string, Map<string, string[]>>} claims Root → reading → the
 *   properties it claims.
 * @property {string[]} readings Every reading `readingOf` gave a probe, sorted,
 *   claimed or not — the `Reading` union (merge/resolve.ts) is derived from
 *   the list the generated module carries, so a reading the resolver returns
 *   that no probe reaches is a type error rather than a claim nothing derives.
 */

/**
 * Probe every root, and derive every reading's claim.
 *
 * Throws rather than deriving a table that is wrong in a way `ri()` cannot
 * recover from: two probes of one reading that emit different properties (a
 * reading that cannot tell them apart needs a finer selector, or a waiver
 * saying why not), and a ledger entry that changes nothing.
 *
 * @param {ReturnType<typeof claimTheme>} theme
 * @param {ReadonlySet<string>} statics The names the static table claims.
 * @returns {DerivedReadings}
 */
function deriveReadings(theme, statics) {
	const snapshot = createThemeSnapshot(theme);

	/** Root → the classes it is probed by: the shared probes, then every class the theme enumerates under it. */
	/** @type {Map<string, Set<string>>} */
	const probed = new Map(ROOTS.map((root) => [root, new Set(rootProbes(root))]));
	for (const { name } of enumerateClassNames(theme).classes) {
		const root = longestRoot(name);
		if (root === null || name.charCodeAt(root.length) !== CC_HYPHEN) continue;
		probed.get(root)?.add(name);
	}

	/** @type {Map<string, Map<string, string[][]>>} */
	const probes = new Map();
	/** @type {Set<string>} */
	const readings = new Set();
	for (const [root, rootNames] of probed) {
		const names = [...rootNames];
		if (acceptsBareModifier(root)) names.push(...SLASH_SHAPES.map((shape) => `${root}${shape}`));
		for (const name of names) {
			if (statics.has(name) || longestRoot(name) !== root) continue;
			const reading = readingOf(name, root, snapshot);
			if (reading === null) continue;
			// Recorded before the emission check: a reading `readingOf` returns is
			// one the `Reading` union must allow, whether or not a probe of it
			// emits. A value that compiles to no rule has no reading (null).
			readings.add(reading);
			const emitted = emittedProperties(theme, name);
			if (emitted === null) continue;
			const byReading = probes.get(root) ?? new Map();
			probes.set(root, byReading);
			const list = byReading.get(reading) ?? [];
			list.push(emitted);
			byReading.set(reading, list);
		}
	}

	const ledger = claimLedger(PREFIX_LEDGER);
	/** @type {Map<string, Map<string, string[]>>} */
	const claims = new Map();
	for (const root of ROOTS) {
		const byReading = probes.get(root);
		if (!byReading) continue;
		/** @type {Map<string, string[]>} */
		const rootClaims = new Map();
		for (const [reading, emitted] of [...byReading].sort(([a], [b]) => compareCodeUnits(a, b))) {
			rootClaims.set(reading, ledger.claim(prefixKey(root, reading), emitted));
		}
		claims.set(root, rootClaims);
	}
	ledger.close();
	return { claims, readings: [...readings].sort() };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * The static table's module.
 *
 * @param {DerivedStatics} derived
 * @returns {string}
 */
function renderStatics({ claims, noNegative }) {
	return [
		...moduleDoc(import.meta.url, {
			lead: ["`ri()` conflict claims for static utilities — the full-class-name table."],
			why: "every claim below is the set of properties the utility families emit for that class, so the engine and its claim cannot drift apart. The deliberate exceptions, and the reason each one exists, live in `scripts/claims/ledgers.mjs`.",
			tail: [
				"Kept apart from prefix-props.generated.ts because the two answer different questions:",
				"this one is keyed by a whole class name (`flex`, `sr-only`), that one by a",
				"prefix a value follows (`p-`, `text-`). Data only: merge/claim-tables.ts",
				"decodes both.",
			],
		}),
		"",
		...claimTableLines(
			"STATIC_CLAIM_GROUPS",
			groupByClaim(claims),
			STATIC_LEDGER,
			"static utility, space-separated",
		),
		"",
		...constList({
			name: "NO_NEGATIVE_NAMES",
			doc: [
				"/**",
				" * Class names whose `-` spelling compiles to nothing although their root",
				" * negates, which only a resolver can tell (merge/claim-tables.ts,",
				" * `NAMES_WITH_NO_NEGATIVE`).",
				" */",
			],
			names: noNegative,
		}),
		"",
	].join("\n");
}

/**
 * The prefix table's module.
 *
 * @param {DerivedReadings} derived
 * @returns {string}
 */
function renderReadings({ claims, readings }) {
	const groups = groupByClaim(
		[...claims].flatMap(([root, byReading]) =>
			[...byReading].map(
				([reading, props]) => /** @type {const} */ ([prefixKey(root, reading), props]),
			),
		),
	);
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"`ri()` conflict claims per root — the properties a class under each root sets,",
				"one claim per reading of its value (merge/resolve.ts, `readingOf`).",
			],
			why: "every claim below is the set of properties the resolvers emit for the probes of that reading, so the engine and its claim cannot drift apart. The deliberate exceptions, and the reason each one exists, live in `scripts/claims/ledgers.mjs`.",
		}),
		"",
		"/**",
		" * Every reading `readingOf` (merge/resolve.ts) gave one of the generator's",
		" * probes, claimed or not: the `Reading` union is derived from this list. A",
		" * value that compiles to no rule has no reading, and claims nothing.",
		" */",
		"export const PREFIX_READINGS = [",
		...readings.map((reading) => `\t${JSON.stringify(reading)},`),
		"] as const;",
		"",
		...claimTableLines(
			"PREFIX_CLAIM_GROUPS",
			groups,
			PREFIX_LEDGER,
			"`root:reading` (a root alone is its `value` reading)",
		),
		"",
	].join("\n");
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

/**
 * Both modules, as path → source.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	const statics = deriveStatics(claimTheme(""));
	const readings = deriveReadings(probeTheme(), new Set(statics.claims.keys()));
	return new Map([
		["src/merge/static-props.generated.ts", renderStatics(statics)],
		["src/merge/prefix-props.generated.ts", renderReadings(readings)],
	]);
}

await command(import.meta.url, generate);
