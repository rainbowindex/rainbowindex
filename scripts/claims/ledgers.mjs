// @ts-check

/**
 * The claim tables' ledgers: the deliberate differences between what a class
 * emits and what `ri()` claims for it, each with the reason it exists, which
 * `generate-claims.mjs` derives both tables under and
 * `__tests__/merge/merge-parity-props.test.ts` holds every class to.
 *
 * Data only. What an entry means — a note, an override, a waiver — is
 * `lib/claims.mjs`; the derivation throws on an entry that names no key of its
 * table or has stopped changing a claim (`claimLedger`), so neither ledger can
 * go stale.
 */

import { BACKDROP_FILTER_SLOTS, FILTER_SLOTS } from "../../src/utilities/effects/filters.js";
import { MASK_LAYER_SLOTS, MASK_STOP_ROOT_NAMES } from "../../src/utilities/effects/masks.js";

/** @typedef {import("../lib/claims.mjs").LedgerEntry} LedgerEntry */

/**
 * `divide-x` and `divide-y`, which both tables key by the same name: the bare
 * class is a whole name of the static table, and a width under it is the root's
 * value reading. A divider is claimed under the `divide` family, without the
 * reverse flag it resets, in both.
 *
 * @type {LedgerEntry}
 */
const DIVIDE_AXES = {
	keys: ["divide-x", "divide-y"],
	reason:
		"a divider is drawn between the children, not on the element, and its reverse:0 is a defensive reset — see space-x",
	effect: { namespace: "divide", drop: ["--ri-divide-x-reverse", "--ri-divide-y-reverse"] },
};

/**
 * The static table's entries for one family's reverse flags.
 *
 * @param {string} family
 * @returns {LedgerEntry}
 */
const reverseFlags = (family) => ({
	keys: [`${family}-x-reverse`, `${family}-y-reverse`],
	reason: `the flag composes with the family's own values instead of conflicting with them, so \`${family}-x-reverse ${family}-x-4\` keeps both classes`,
	effect: { namespace: family },
});

/**
 * The static table's ledger, keyed by whole class name: notes first, for a
 * derived claim that reads oddly, then the overrides.
 *
 * @type {readonly LedgerEntry[]}
 */
export const STATIC_LEDGER = [
	{
		keys: ["filter"],
		reason:
			"the bare form enables the chain without contributing to it, so it claims the shorthand alone and composes with every function to its left — `filter-none` below is the spelling that resets them",
	},
	{
		keys: ["backdrop-filter"],
		reason: "see `filter` — the bare backdrop form enables without resetting",
	},
	{
		keys: ["backdrop-blur-none"],
		reason:
			"it clears the blur slot and nothing else, so it claims what every other backdrop-blur spelling claims — which is what lets it dedupe against `backdrop-blur-lg` while leaving a `backdrop-invert` beside it alone",
	},
	{
		keys: ["translate-3d"],
		reason:
			"it only opts into the Z axis and claims the same property as `translate-none`, so a later reset still wins and two of them dedupe",
	},
	{
		keys: ["ring"],
		reason:
			"a bare ring is a 1px width; each composable family claims the shared `box-shadow` plus its own slot var, so shadow/inset-shadow/ring/inset-ring coexist while same-family repeats dedupe",
	},
	reverseFlags("space"),
	reverseFlags("divide"),
	{
		keys: ["outline-hidden"],
		reason:
			"it emits the `outline` shorthand, but claiming every sub-property is strictly more precise: an `outline-offset-2` to its right survives and an `outline-dashed` to its left does not",
		effect: { replace: ["outline-style", "outline-width", "outline-color", "outline-offset"] },
	},
	{
		keys: ["filter-none"],
		reason:
			"the reset clears the whole chain, so it must dominate every individual filter function to its left — each of those claims one slot",
		effect: { add: FILTER_SLOTS },
	},
	{
		keys: ["backdrop-filter-none"],
		reason: "see filter-none — the backdrop chain resets the same way",
		effect: { add: BACKDROP_FILTER_SLOTS },
	},
	{
		keys: ["solid", "dashed", "dotted", "double", "hidden", "none"].map(
			(style) => `divide-${style}`,
		),
		reason:
			"a divide style is drawn between children, so it must not conflict with the element's own border-style",
		effect: { namespace: "divide" },
	},
	DIVIDE_AXES,
	{
		keys: ["none", "solid", "dashed", "dotted", "double"].map((style) => `outline-${style}`),
		reason:
			"it fills the style slot with the value it gives `outline-style`, which it claims — the slot has no other writer to conflict with",
		effect: { drop: ["--ri-outline-style"] },
	},
];

/**
 * The prefix table's ledger, keyed as the table is (`prefixKey`,
 * merge/claim-codec.ts): a root for every reading of it, `root:reading` for one.
 *
 * @type {readonly LedgerEntry[]}
 */
export const PREFIX_LEDGER = [
	{
		keys: ["space-x", "space-y"],
		reason:
			"space between is margin on the children, not on the element, so it must not conflict with the element's own margin; its reverse:0 is a defensive reset, not a claim — only space-*-reverse claims the flag, so `space-x-reverse space-x-4` keeps both classes",
		effect: { namespace: "space", drop: ["--ri-space-x-reverse", "--ri-space-y-reverse"] },
	},
	DIVIDE_AXES,
	{
		keys: ["divide"],
		reason: "a divider's colour lands on the children, so it never conflicts with `border-*`",
		effect: { namespace: "divide" },
	},
	{
		keys: ["placeholder"],
		reason:
			'the colour lands inside `&::placeholder`, so it never conflicts with `text-*` — without the scope `ri("text-red-500 placeholder-gray-400")` dropped one',
		effect: { namespace: "placeholder" },
	},
	{
		keys: ["scale"],
		reason:
			"a bare scale writes both axis slots but claims only `scale`: the axes are claimed by scale-x/scale-y alone, so an axis tweak is never dropped by a bare scale",
		effect: { drop: ["--ri-scale-x", "--ri-scale-y"] },
	},
	{
		keys: ["outline:bare", "outline:width"],
		reason:
			"an outline width draws in the style slot's style, `outline-style: var(--ri-outline-style, solid)` — a read of the slot, not a style of its own, so `outline-dashed outline-2` keeps both classes",
		effect: { drop: ["outline-style"] },
	},
	{
		keys: ["filter"],
		reason:
			"an arbitrary filter replaces the whole chain, so it must dominate every filter function to its left, each of which claims one slot",
		effect: { add: FILTER_SLOTS },
	},
	{
		keys: ["backdrop-filter"],
		reason: "see `filter` — the backdrop chain is replaced the same way",
		effect: { add: BACKDROP_FILTER_SLOTS },
	},
	{
		keys: ["font:family"],
		reason:
			"a font slot carries the slot's feature and variation settings, so selecting one slot must reset the other's — the class emits them only when the theme declares them, and the snapshot carries slot names, not their settings",
		effect: { add: ["font-feature-settings", "font-variation-settings"] },
	},
	{
		keys: [...MASK_STOP_ROOT_NAMES, "mask-linear", "mask-conic"],
		reason:
			"every class of a mask family or edge writes its layer slot with the same image, read from the stop vars it does claim, so same-family from/to classes keep composing",
		effect: { drop: MASK_LAYER_SLOTS },
	},
	{
		keys: [
			...MASK_STOP_ROOT_NAMES.filter((root) => !/^mask-[xy]-/.test(root)),
			"mask-linear",
			"mask-conic",
		],
		reason:
			"a mask gradient's layers intersect, so it writes `intersect`; the mask-{add,subtract,intersect,exclude} statics own the property and sort after it, so one family's gradient must not dominate them — the two axes, which draw two layers of their own, do claim it",
		effect: { drop: ["mask-composite"] },
	},
	{
		keys: ["shadow:slash"],
		reason:
			"the default shadow's `/alpha` is written into the family's alpha slot, which rides with the size: the class claims what a size claims, so a later size replaces it whole",
		effect: { drop: ["--ri-shadow-alpha"] },
	},
	{
		keys: ["bg-conic:bare", "bg-radial:bare"],
		reason:
			"a bare gradient replaces an angled or positioned one of its kind, the way Tailwind groups them: `bg-conic-45 bg-conic` keeps the bare form alone, so it claims the position slot the angle was written into",
		effect: { add: ["--ri-gradient-position"] },
	},
	{
		keys: ["bg-conic:slash", "bg-radial:slash"],
		reason:
			"a gradient's bare form reads its modifier as the interpolation method and writes the position slot for it (`bg-conic/oklab`); a modifier that is no method leaves the slot unwritten, and the reading cannot tell the two apart",
		over: true,
	},
];
