// @ts-check

/**
 * The claim tables' model: how the engine is read for what a class emits, the
 * surface it is probed on, what a ledger entry does to a claim, how a stale
 * entry is caught, and how a table is written out. `generate-claims.mjs`
 * derives both tables through it, and the slot readers are read off the same
 * probe surface. What an entry allows a claim to differ by is
 * {@link allowanceOf}, read off the same effects the tables are written with.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
// The engine's own modules, read where `ri()` and the build read them. A script
// that imports this runs with `./engine.mjs` preloaded, which resolves them.
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { encodeClaimGroup, namespacedClaim, readPrefixKey } from "../../src/merge/claim-codec.js";
import { DISCARD } from "../../src/report.js";
import { BARE_VALUE, joinRoot } from "../../src/utilities/build.js";
import { FAMILY_PROBE_VALUES } from "../../src/utilities/custom-probes.js";
import { resolveUtility } from "../../src/utilities/index.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { wrapComment, wrapDocComment } from "./layout.mjs";
import { ROOT } from "./repo.mjs";

/**
 * What an override does to the properties a class emits.
 *
 * - `replace` claims exactly the properties it names instead.
 * - `drop` claims less, where a declaration reads a slot instead of setting a
 *   value of its own.
 * - `add` claims more than the class emits, for a reset that has to dominate
 *   the slots it clears.
 * - `namespace` scopes the claim to a `~family:` merge key, which partitions
 *   the property rather than renaming it: two families that write the same
 *   property on different elements must not annihilate each other.
 *
 * @typedef {{ readonly replace: readonly string[] }
 *   | { readonly drop?: readonly string[]; readonly add?: readonly string[]; readonly namespace?: string }} ClaimEffect
 */

/**
 * One entry of a claim ledger: the keys it is for, and why. An entry with an
 * `effect` is an override. One with `over` is a waiver: the probes of its keys
 * emit different properties, which one claim cannot tell apart, and their union
 * is claimed. An entry with neither is a note, for a derived claim that reads
 * oddly. Every reason is carried into the generated file.
 *
 * A key is the generated table's own: a static class name, or a prefix key
 * (`prefixKey`, merge/claim-codec.ts) — a root for its value reading,
 * `root:reading` for any other. A root names every reading of it.
 *
 * @typedef {object} LedgerEntry
 * @property {readonly string[]} keys
 * @property {string} reason
 * @property {ClaimEffect} [effect]
 * @property {true} [over]
 */

/**
 * Whether a ledger key names `key`: it is the key, or the root `key` is a
 * reading of (`readPrefixKey`, merge/claim-codec.ts).
 *
 * @param {string} named
 * @param {string} key
 */
const names = (named, key) => key === named || readPrefixKey(key).root === named;

/**
 * Whether an entry shapes a claim or its check: an override or a waiver, not a note.
 *
 * @param {LedgerEntry} entry
 */
const shapes = (entry) => entry.effect !== undefined || entry.over === true;

/**
 * The overrides and waivers for `key`, in ledger order.
 *
 * @param {readonly LedgerEntry[]} ledger
 * @param {string} key
 * @returns {LedgerEntry[]}
 */
export function overridesFor(ledger, key) {
	return ledger.filter((entry) => shapes(entry) && entry.keys.some((named) => names(named, key)));
}

/**
 * The theme `themeCss` declares, which is what a table is probed under.
 *
 * @param {string} themeCss
 */
export const claimTheme = (themeCss) => analyzeProjectCSS(themeCss).theme;

/**
 * The theme every root is probed under: the Tailwind preset, which names every
 * scale a reading can need — sizes, weights, shadows and radii with a DEFAULT,
 * colours — plus a fluid range, so the fluid roots emit. Read when asked, so
 * importing this reads nothing.
 */
export const probeTheme = () =>
	claimTheme(`${readFileSync(join(ROOT, "src/styles/tailwind.css"), "utf8")}
@fluid { min: 20rem; max: 80rem; }
@fluid card { min: 20rem; max: 60rem; }
`);

/**
 * The arbitrary values every root is probed with, besides the engine's own
 * family probes: each spelling of an arbitrary value a family reads, and a
 * reading can be told apart by. None carries a `/modifier`, which changes what
 * a value emits (an alpha slot beside a shadow), not what it is claimed by: a
 * generator that reads one adds it.
 */
const ARBITRARY_SHAPES = [
	"[3px]",
	"[50%]",
	"[1.5]",
	"[45deg]",
	"[red]",
	"[#fff]",
	"[rgb(0_0_0)]",
	"[var(--x)]",
	"(--x)",
	"[color:var(--x)]",
	"(color:--x)",
	"[length:var(--x)]",
	"(length:--x)",
	"[number:2]",
	"[percentage:50%]",
	"[url(/a.png)]",
	"[image:url(/a.png)]",
	"[linear-gradient(red,blue)]",
	"[family-name:Inter]",
	"['Inter',_serif]",
	"[0_1px_2px_red]",
	"[circle_at_top]",
	"[50%_30%]",
	"[to_bottom]",
	"[auto]",
];

/**
 * The classes a root is probed by: the bare root, and the root under each family
 * probe and each arbitrary shape. A generator adds its own spellings on top.
 *
 * @param {string} root
 * @returns {string[]}
 */
export const rootProbes = (root) =>
	[BARE_VALUE, ...FAMILY_PROBE_VALUES, ...ARBITRARY_SHAPES].map((value) => joinRoot(root, value));

/**
 * The properties a class emits, in emission order, without repeats; null when
 * it compiles to nothing.
 *
 * @param {ReturnType<typeof claimTheme>} theme
 * @param {string} name
 * @returns {string[] | null}
 */
export function emittedProperties(theme, name) {
	// The engine's own answer, which a generator writes rather than restating.
	const result = resolveUtility(parseUtility(name), theme, DISCARD);
	if (!result || result.declarations.length === 0) return null;
	return [...new Set(result.declarations.map((d) => d.property))];
}

/**
 * The properties `emitted` claims under `overrides`, applied in ledger order,
 * and the family the last `namespace` among them scopes the claim to.
 *
 * @param {readonly LedgerEntry[]} overrides
 * @param {readonly string[]} emitted
 * @returns {{ properties: string[]; namespace: string | undefined }}
 */
function applyEffects(overrides, emitted) {
	let properties = [...emitted];
	/** @type {string | undefined} */
	let namespace;
	for (const { effect } of overrides) {
		if (effect === undefined) continue;
		if ("replace" in effect) {
			properties = [...effect.replace];
			continue;
		}
		const { drop, add } = effect;
		if (drop) properties = properties.filter((prop) => !drop.includes(prop));
		if (add) properties = [...properties, ...add.filter((prop) => !properties.includes(prop))];
		namespace = effect.namespace ?? namespace;
	}
	return { properties, namespace };
}

/**
 * What a class that emits `emitted` claims under `overrides`.
 *
 * @param {readonly LedgerEntry[]} overrides
 * @param {readonly string[]} emitted
 * @returns {string[]}
 */
function applyOverrides(overrides, emitted) {
	const { properties, namespace } = applyEffects(overrides, emitted);
	return namespace === undefined
		? properties
		: properties.map((prop) => namespacedClaim(namespace, prop));
}

/**
 * What a claim for `key` may differ from what its class emits by, read off the
 * overrides that write the claim: an emitted property `drops` when the
 * overrides leave it out, a claimed one `adds` when they claim it with nothing
 * emitted, and anything goes under a waiver (`over`). A namespace scopes a
 * property without leaving it out.
 *
 * @param {readonly LedgerEntry[]} ledger
 * @param {string} key
 */
export function allowanceOf(ledger, key) {
	const overrides = overridesFor(ledger, key);
	const added = applyEffects(overrides, []).properties;
	return {
		/** @param {string} property */
		drops: (property) => !applyEffects(overrides, [property]).properties.includes(property),
		/** @param {string} property */
		adds: (property) => added.includes(property),
		over: overrides.some((entry) => entry.over === true),
	};
}

/**
 * @param {readonly string[]} a
 * @param {readonly string[]} b
 */
const sameSet = (a, b) => a.length === b.length && a.every((prop) => b.includes(prop));

/**
 * Derives claims under a ledger, and holds the ledger to them.
 *
 * `close()` throws rather than let a table be written that is wrong in a way
 * `ri()` cannot recover from: a key whose probes emit different properties with
 * no waiver saying why (it needs a finer selector); an entry naming a key the
 * table does not claim; an override whose removal would change no claim — each
 * judged alone, not the ledger's combined effect — and a waiver no probe needs;
 * and a note on a key an override or waiver already gives its reason for. So
 * the ledger cannot go stale.
 *
 * @param {readonly LedgerEntry[]} ledger
 */
export function claimLedger(ledger) {
	/** @type {Set<LedgerEntry>} */
	const used = new Set();
	/** @type {string[]} */
	const claimed = [];
	/** @type {string[]} */
	const divergent = [];
	return {
		/**
		 * The claim for `key`: the union of what its probes emit, under the
		 * overrides for it.
		 *
		 * @param {string} key
		 * @param {readonly (readonly string[])[]} emitted What each probe of `key` emits.
		 * @returns {string[]}
		 */
		claim(key, emitted) {
			claimed.push(key);
			const applying = overridesFor(ledger, key);
			const union = [...new Set(emitted.flat())];
			const claim = applyOverrides(applying, union);
			// Each override on its own merits: one is used where the claim would
			// differ without it, so of two on one key, one that the other already
			// covers is caught as the no-op it is.
			for (const override of applying) {
				const others = applying.filter((other) => other !== override);
				if (!sameSet(applyOverrides(others, union), claim)) used.add(override);
			}
			for (const list of emitted) {
				if (sameSet(applyOverrides(applying, list), claim)) continue;
				const waiver = applying.find((entry) => entry.over === true);
				if (waiver) used.add(waiver);
				else
					divergent.push(
						`${key} claims [${claim.join(" ")}] but a probe emits [${list.join(" ")}]`,
					);
			}
			return claim;
		},
		/** Throws on a divergent key, then on the first stale entry. */
		close() {
			if (divergent.length > 0) {
				throw new Error(
					`Readings whose probes emit different properties:\n  ${[...new Set(divergent)].join("\n  ")}`,
				);
			}
			for (const entry of ledger) {
				for (const named of entry.keys) {
					if (!claimed.some((key) => names(named, key))) {
						throw new Error(`The claim ledger names ${named}, which the table does not claim`);
					}
				}
				if (shapes(entry)) {
					if (used.has(entry)) continue;
					throw new Error(
						`The claim override for ${entry.keys.join(", ")} changes nothing — delete it`,
					);
				}
				const overridden = entry.keys.find((key) => overridesFor(ledger, key).length > 0);
				if (overridden !== undefined) {
					throw new Error(
						`${overridden} has both a note and an override — the override carries the reason`,
					);
				}
			}
		},
	};
}

/**
 * One group per distinct claim, in first-appearance order: the claim → every
 * key that claims exactly that. Every key in a group shares one frozen array
 * once the table is decoded (src/merge/claim-tables.ts).
 *
 * @param {Iterable<readonly [string, readonly string[]]>} claims Key → its claim.
 * @returns {{ claim: readonly string[]; keys: string[] }[]}
 */
export function groupByClaim(claims) {
	/** @type {Map<string, { claim: readonly string[]; keys: string[] }>} */
	const groups = new Map();
	for (const [key, claim] of claims) {
		const group = groups.get(claim.join(" "));
		if (group) group.keys.push(key);
		else groups.set(claim.join(" "), { claim, keys: [key] });
	}
	return [...groups.values()];
}

/**
 * A claim table as the generated module exports it: its doc comment, which
 * states the encoding, then `export const <name>`, one string per group in the
 * engine's encoding (`encodeClaimGroup`, merge/claim-codec.ts, which
 * merge/claim-tables.ts decodes), under the reasons the ledger gives for its
 * keys as comments. A reason is written once in the table, above the first key
 * it is for.
 *
 * @param {string} name The exported table's name.
 * @param {readonly { claim: readonly string[]; keys: readonly string[] }[]} groups
 * @param {readonly LedgerEntry[]} ledger
 * @param {string} keyedBy What a key is, as the encoding paragraph names it.
 * @returns {string[]} Lines.
 */
export function claimTableLines(name, groups, ledger, keyedBy) {
	const out = [
		"/**",
		...wrapDocComment(
			`One entry per distinct claim, in the encoding \`encodeClaimGroup\` (merge/claim-codec.ts) writes and merge/claim-tables.ts decodes: the properties, \`|\`, then every ${keyedBy} that claims exactly those, so each name is still a literal string in this file, which is what a grep for a class has to find. A \`~family:\` prefix on a property scopes the claim to that family's merge key, partitioning the property instead of renaming it: two families that write one property on different elements must not annihilate each other.`,
		),
		" */",
		`export const ${name}: readonly string[] = [`,
	];
	/** @type {Set<LedgerEntry>} */
	const written = new Set();
	for (const { claim, keys } of groups) {
		for (const key of keys) {
			for (const entry of ledger) {
				if (written.has(entry) || !entry.keys.some((named) => names(named, key))) continue;
				written.add(entry);
				out.push(...wrapComment(`${key}: ${entry.reason}`, 1));
			}
		}
		out.push(`\t${JSON.stringify(encodeClaimGroup(claim, keys))},`);
	}
	out.push("];");
	return out;
}
