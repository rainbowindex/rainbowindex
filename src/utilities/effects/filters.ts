/**
 * Filter & backdrop-filter utilities — the composable slot-var system for
 * blur/brightness/contrast/…/drop-shadow and their backdrop-* counterparts —
 * and the mix-blend statics, which fit no other family.
 */

import { BARE_VALUE } from "../build.js";
import { readScale, type UtilityResolver, wholeCSS } from "../context.js";
import type { UtilityResult } from "../result.js";
import { optionalSlots, type SlotChain, writeSlot } from "../slots.js";
import type { Ladder } from "../ladder.js";
import { staticTable } from "../static-table.js";
import { BLEND_MODES } from "../values.js";
import { ANGLE_SAMPLES, FILTER_AMOUNT_SAMPLES, sampled } from "../samples.js";
import { type ShadowFamilySpec, shadowRow } from "./shadow-family.js";
import { type Family, ladderRows, type RowValues } from "../roots/types.js";

/**
 * What a `*-none` filter writes into its slot: nothing. The chain reads every
 * slot as `var(--ri-x,)`, so a cleared slot contributes no function, and a
 * chain with every slot cleared is empty and computes to `none`. Writing an
 * identity function (`blur(0)`) kept the computed filter non-`none`, which
 * makes the element a containing block for `position: fixed` descendants and a
 * stacking context — `md:blur-none` meant as a reset trapped a fixed overlay.
 */
const FILTER_SLOT_CLEARED = "initial";

/**
 * The value part that resets: `blur-none` and `backdrop-blur-none` clear their
 * own slot and re-emit the chain, `filter-none` and `backdrop-filter-none`
 * replace the property outright.
 */
const FILTER_RESET = "none";

/**
 * How a chain member's value reads, which is what decides the value space its
 * root is offered:
 *
 * - `bare` — the bare name is a value of its own (`grayscale` →
 *   `grayscale(100%)`) and the amount clamps at 100%, which CSS filter-effects
 *   says of `grayscale()`, `invert()` and `sepia()`. The two go together: a
 *   function has a bare form *because* 100% is its natural maximum.
 * - `amount` — no bare form, and nothing clamps the amount at 100%:
 *   `brightness(200%)`, `contrast(150%)` and `saturate(200%)` each mean
 *   something, so the ladder runs past it.
 * - `percent` — no bare form, and the amount clamps at 100%, so the plain
 *   percentage is the whole space: the backdrop chain's `opacity()`.
 * - `angle` — a signed angle rather than an amount: `hue-rotate` alone, which is
 *   also the one member a leading `-` turns around.
 * - `own` — a reading of its own: `blur` reads `@blur`, and `drop-shadow` is a
 *   shadow family.
 */
type FilterValueShape = "bare" | "amount" | "percent" | "angle" | "own";

/** One of the two composable chains. */
type ChainSide = "filter" | "backdrop";

/**
 * Every function of the two composable chains, in CSS application order —
 * filter functions compose in the order they are written, so this order is the
 * emitted one — with the shape of the value its member root reads, and the
 * chain it is on where it is on one only: `drop-shadow()` is the `filter`
 * chain's, and `opacity()` the backdrop chain's (`opacity-50` is the plain
 * opacity utility). The chains' slots and the member ladders are both read off
 * this one list, so a member cannot resolve and write a slot its chain never
 * reads.
 */
const CHAIN_FUNCTIONS: ReadonlyArray<
	readonly [fn: string, shape: FilterValueShape, only?: ChainSide]
> = [
	["blur", "own"],
	["brightness", "amount"],
	["contrast", "amount"],
	["grayscale", "bare"],
	["hue-rotate", "angle"],
	["invert", "bare"],
	["saturate", "amount"],
	["sepia", "bare"],
	["drop-shadow", "own", "filter"],
	["opacity", "percent", "backdrop"],
];

/** The functions of one chain, in application order. */
const chainFunctions = (side: ChainSide) =>
	CHAIN_FUNCTIONS.filter(([, , only]) => only === undefined || only === side);

/** What a member's root is spelled after on each chain: `blur`, `backdrop-blur`. */
const MEMBER_PREFIX: Readonly<Record<ChainSide, string>> = { filter: "", backdrop: "backdrop-" };

/** A member's root on a chain: `backdrop-blur`. */
const memberRoot = (side: ChainSide, fn: string): string => `${MEMBER_PREFIX[side]}${fn}`;

/** The slot a member writes, named after its root: `--ri-backdrop-blur`. */
const slotOf = (side: ChainSide, fn: string): string => `--ri-${memberRoot(side, fn)}`;

/**
 * Every slot variable in the composable `filter` / `backdrop-filter` chains.
 *
 * These belong to the spellings that REPLACE the chain — `filter-none`,
 * `filter-[v]` and the backdrop equivalents — so those dominate any individual
 * filter function to their left. An individual function claims only its own
 * slot plus the shared shorthand, which is what lets `blur-sm grayscale`
 * survive as a pair while `blur-sm blur-md` still dedupes.
 *
 * The shadow and ring families work the same way and need no such list:
 * nothing expands `box-shadow`, so claiming it never reaches another family's
 * slot. Filters only needed one because the reset is spelled as a member of
 * the family rather than as a separate property.
 *
 * In CSS application order ({@link CHAIN_FUNCTIONS}). The merge side treats the
 * list as a set and does not care.
 */
export const FILTER_SLOTS: readonly string[] = Object.freeze(
	chainFunctions("filter").map(([fn]) => slotOf("filter", fn)),
);

export const BACKDROP_FILTER_SLOTS: readonly string[] = Object.freeze(
	chainFunctions("backdrop").map(([fn]) => slotOf("backdrop", fn)),
);

const FILTER: SlotChain = optionalSlots("filter", FILTER_SLOTS);
const BACKDROP: SlotChain = optionalSlots("backdrop-filter", BACKDROP_FILTER_SLOTS);

const CHAINS: Readonly<Record<ChainSide, SlotChain>> = { filter: FILTER, backdrop: BACKDROP };

/** One member's slot written, and its chain re-emitted. */
function chainSlot(side: ChainSide, fn: string, value: string): UtilityResult {
	return writeSlot(CHAINS[side], slotOf(side, fn), value);
}

/**
 * `drop-shadow-*`: the shared shadow template, written into the filter chain.
 * It has a reset and no `initial`: Tailwind does not register one here, and
 * the filter chain has no colour var to unset that the shadow families do.
 */
const DROP_SHADOW: ShadowFamilySpec = {
	// Clears the slot, like `blur-none` (see FILTER_SLOT_CLEARED).
	none: () => chainSlot("filter", "drop-shadow", FILTER_SLOT_CLEARED),
	colorVar: "--ri-drop-shadow-color",
	initial: false,
	// One `drop-shadow()` per layer, space-joined: the function takes a single
	// shadow, so a two-layer value written as `drop-shadow(a, b)` is invalid and
	// drops silently.
	wrap: (layers) =>
		chainSlot("filter", "drop-shadow", layers.map((l) => `drop-shadow(${l})`).join(" ")),
};

const FILTER_STATICS = staticTable([
	// Bare `filter` enables the chain and contributes nothing of its own, which
	// is what makes a v3-era `filter blur-sm` string work; `filter-none` is the
	// reset. The grayscale/invert/sepia bare names are chain members, answered
	// below.
	{ root: "filter", property: "filter", values: { "": FILTER.composed, [FILTER_RESET]: "none" } },
	// `backdrop-blur-none` is NOT here: it clears the blur slot and re-emits the
	// chain, exactly as `blur-none` does and as Tailwind v4 does, so it composes
	// with the other backdrop functions instead of erasing them.
	// `backdrop-filter-none` is the spelling that resets everything.
	{
		root: "backdrop-filter",
		property: "backdrop-filter",
		values: { "": BACKDROP.composed },
	},
	{
		root: "mix-blend",
		property: "mix-blend-mode",
		values: [...BLEND_MODES, "plus-darker", "plus-lighter"],
	},
]);

/** The `blur-*` value part the filter answers with no theme token behind it — the
 *  blur slot's reset, on the `blur` and `backdrop-blur` roots alike, and a whole
 *  name the parser keeps on both. */
const BLUR_VALUES = { kinds: ["blur"], whole: [FILTER_RESET] } satisfies RowValues;

/**
 * One chain member's ladder: the function's argument, by the shape of its
 * value — the bare name at 100%, an integer amount as a percentage, an angle in
 * degrees that a leading `-` turns around, or an arbitrary value — written into
 * its slot and the chain re-emitted; and the value space each shape is offered.
 * An unclamped amount and an angle are every integer, so the samples are the
 * space; a bare member's or a clamped percentage's space is what its ladder
 * states: the percentage, and a bare member's bare name, which is a whole name
 * the parser keeps.
 */
function memberLadder(
	side: ChainSide,
	fn: string,
	shape: Exclude<FilterValueShape, "own">,
): Ladder {
	const property = (argument: string) => chainSlot(side, fn, `${fn}(${argument})`);
	switch (shape) {
		case "bare":
			return {
				property,
				keywords: { [BARE_VALUE]: "100%" },
				int: "%",
				kinds: ["percent"],
				whole: [BARE_VALUE],
			};
		case "amount":
			return { property, int: "%", ...sampled(FILTER_AMOUNT_SAMPLES) };
		case "percent":
			return { property, int: "%", kinds: ["percent"] };
		case "angle":
			// A hue rotation is an angle.
			return { property, int: "deg", negate: "sign", ...sampled(ANGLE_SAMPLES) };
	}
}

/** The shapes a member ladder reads, in the order their roots are registered. */
const MEMBER_ORDER = ["amount", "bare", "angle", "percent"] as const;

/**
 * One chain's members, each a ladder on its own root, by shape and then in
 * application order — the row order the generated root names follow.
 */
function memberLadders(side: ChainSide): Record<string, Ladder> {
	const members = chainFunctions(side);
	return Object.fromEntries(
		MEMBER_ORDER.flatMap((order) =>
			members
				.filter(([, shape]) => shape === order)
				.map(([fn]) => [memberRoot(side, fn), memberLadder(side, fn, order)]),
		),
	);
}

/** Every chain member on both chains, by root. */
const FILTER_MEMBER_LADDERS: Readonly<Record<string, Ladder>> = Object.freeze({
	...memberLadders("filter"),
	...memberLadders("backdrop"),
});

/**
 * `blur-*` and `backdrop-blur-*`: the theme's `@blur` names (the bare root reads
 * `DEFAULT`), an arbitrary value, or the reset. `blur-none` composes via the
 * slot var rather than resetting the whole property, so it clears the blur and
 * leaves a sibling `grayscale` alone. A theme entry named `none` replaces the
 * reset rather than losing to it — every named scale resolves theme-first, and
 * RI-1124 warns at definition.
 */
function blur(side: ChainSide): UtilityResolver {
	return (ctx) => {
		const token = readScale(ctx.theme.blur, ctx);
		if (token !== null) return chainSlot(side, "blur", `blur(${token})`);
		if (ctx.value === FILTER_RESET) return chainSlot(side, "blur", FILTER_SLOT_CLEARED);
		const arb = wholeCSS(ctx);
		return arb === null ? null : chainSlot(side, "blur", `blur(${arb})`);
	};
}

const FILTER_LADDERS = {
	// filter-(--c) / filter-[v]: a literal filter value that overrides the composition.
	filter: { property: "filter" },
	// backdrop-filter-none / -(--c) / -[v]: the whole chain replaced. The reset is
	// a whole name the parser keeps; its filter-side twin is a static.
	"backdrop-filter": {
		property: "backdrop-filter",
		keywords: { [FILTER_RESET]: "none" },
		whole: [FILTER_RESET],
	},
} as const satisfies Record<string, Ladder>;

/** The filter roots, both chains' members, and the mix-blend statics. */
export const FILTERS: Family = {
	rows: [
		shadowRow("drop-shadow", DROP_SHADOW),
		...ladderRows(FILTER_LADDERS),
		...ladderRows(FILTER_MEMBER_LADDERS),
		{ roots: ["blur"], resolvers: [blur("filter")], ...BLUR_VALUES },
		{ roots: ["backdrop-blur"], resolvers: [blur("backdrop")], ...BLUR_VALUES },
	],
	statics: FILTER_STATICS,
	// The slots the composable `filter` and `backdrop-filter` chains meet on,
	// `drop-shadow`'s geometry layer among them. Every filter utility writes one
	// slot and re-emits the whole chain — `filter: var(--ri-blur,) …
	// var(--ri-drop-shadow,)` — which lets `blur-sm grayscale` compose, and makes
	// each member a slot read on an element another class may have written it
	// on: left unregistered, a parent's `drop-shadow-md` would paint on a child
	// whose only filter class is `blur-sm`. `syntax: "*"` with no initial value,
	// as Tailwind registers every `--tw-*` member of both chains, so each
	// `var(--ri-…,)` contributes nothing until a class writes it and a reset
	// spelled `--ri-blur: initial` keeps meaning "contribute nothing".
	//
	// Two rows rather than one, because they are two features: an element with
	// `backdrop-blur` reads nothing of the `filter` chain.
	support: [
		{ id: "filter", registrations: FILTER.slots },
		{ id: "backdrop", registrations: BACKDROP.slots },
	],
};
