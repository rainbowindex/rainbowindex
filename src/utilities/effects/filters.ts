/**
 * Filter & backdrop-filter utilities — the composable slot-var system for
 * blur/brightness/contrast/…/drop-shadow and their backdrop-* counterparts —
 * and the mix-blend statics, which fit no other family.
 */

import { type UtilityResolver, wholeCSS } from "../context.js";
import { BARE_VALUE, type UtilityResult } from "../result.js";
import { optionalSlots, type SlotChain, writeSlot } from "../slots.js";
import { type Ladder, readScale } from "../ladder.js";
import { staticTable } from "../static-table.js";
import { BLEND_MODES } from "../values.js";
import { ANGLE_SAMPLES, FILTER_AMOUNT_SAMPLES, sampled } from "../samples.js";
import {
	SHADOW_KINDS,
	SHADOW_NONE,
	type ShadowFamily,
	type ShadowReadings,
	shadowFamily,
} from "./shadows.js";
import { colorReading, type Family, ladderRows } from "../roots/types.js";
import type { RowValues } from "../value-space.js";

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

/** One chain, and the prefix its members' slots are named by. */
interface FilterChain extends SlotChain {
	readonly slotPrefix: string;
}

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
 *   something, so the ladder runs past it. The backdrop chain's `opacity()`
 *   clamps at 100%, but has no bare form.
 * - `angle` — a signed angle rather than an amount: `hue-rotate` alone, which is
 *   also the one member a leading `-` turns around.
 * - `own` — a reading of its own: `blur` reads `@blur`, and `drop-shadow` is a
 *   shadow family (effects/shadows.ts).
 */
export type FilterValueShape = "bare" | "amount" | "angle" | "own";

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
	readonly [fn: string, shape: FilterValueShape, only?: "filter" | "backdrop"]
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
	["opacity", "amount", "backdrop"],
];

/** The functions of one chain, in application order. */
const chainFunctions = (side: "filter" | "backdrop") =>
	CHAIN_FUNCTIONS.filter(([, , only]) => only === undefined || only === side);

const BACKDROP_PREFIX = "backdrop-";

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
	chainFunctions("filter").map(([fn]) => `--ri-${fn}`),
);

export const BACKDROP_FILTER_SLOTS: readonly string[] = Object.freeze(
	chainFunctions("backdrop").map(([fn]) => `--ri-${BACKDROP_PREFIX}${fn}`),
);

export const FILTER: FilterChain = {
	...optionalSlots("filter", FILTER_SLOTS),
	slotPrefix: "--ri-",
};
export const BACKDROP: FilterChain = {
	...optionalSlots("backdrop-filter", BACKDROP_FILTER_SLOTS),
	slotPrefix: "--ri-backdrop-",
};

function chainSlot(chain: FilterChain, fn: string, value: string): UtilityResult {
	return writeSlot(chain, `${chain.slotPrefix}${fn}`, value);
}

/**
 * `drop-shadow-*`. No `initial`: Tailwind does not register one here, and the
 * filter chain has no colour var to unset that the shadow families do.
 */
const DROP_SHADOW: ShadowFamily = {
	// Clears the slot, like `blur-none` (see FILTER_SLOT_CLEARED).
	none: () => chainSlot(FILTER, "drop-shadow", FILTER_SLOT_CLEARED),
	colorVar: "--ri-drop-shadow-color",
	initial: false,
	// One `drop-shadow()` per layer, space-joined: the function takes a single
	// shadow, so a two-layer value written as `drop-shadow(a, b)` is invalid and
	// drops silently.
	wrap: (layers) =>
		chainSlot(FILTER, "drop-shadow", layers.map((l) => `drop-shadow(${l})`).join(" ")),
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
 * The amount is every integer on all three, so the samples are the space; a
 * bare member's space is what its ladder states: the percentage, and the bare
 * name, which is a whole name the parser keeps. The backdrop-only `opacity()`
 * clamps at 100%, as `opacity()` does, and has no bare form, so the plain
 * percentage its steps state is its whole space.
 */
function memberLadder(
	chain: FilterChain,
	fn: string,
	shape: Exclude<FilterValueShape, "own">,
	only: boolean,
): Ladder {
	const property = (argument: string) => chainSlot(chain, fn, `${fn}(${argument})`);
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
			return only
				? { property, int: "%", kinds: ["percent"] }
				: { property, int: "%", ...sampled(FILTER_AMOUNT_SAMPLES) };
		case "angle":
			// A hue rotation is an angle.
			return { property, int: "deg", negate: "sign", ...sampled(ANGLE_SAMPLES) };
	}
}

/** The shapes a member ladder reads, in the order their roots are registered. */
const MEMBER_ORDER = ["amount", "bare", "angle"] as const;

/**
 * One chain's members, each a ladder on its own root: the functions the chain
 * shares with the other (`shared`) or has alone, by shape and then in
 * application order — the row order the generated root names follow.
 */
function memberLadders(
	chain: FilterChain,
	prefix: string,
	side: "filter" | "backdrop",
	shared: boolean,
): Record<string, Ladder> {
	const members = chainFunctions(side).filter(([, , only]) => (only === undefined) === shared);
	return Object.fromEntries(
		MEMBER_ORDER.flatMap((order) =>
			members
				.filter(([, shape]) => shape === order)
				.map(([fn]) => [`${prefix}${fn}`, memberLadder(chain, fn, order, !shared)]),
		),
	);
}

/** Every chain member on both chains, by root. */
const FILTER_MEMBER_LADDERS: Readonly<Record<string, Ladder>> = Object.freeze({
	...memberLadders(FILTER, "", "filter", true),
	...memberLadders(BACKDROP, BACKDROP_PREFIX, "backdrop", true),
	...memberLadders(BACKDROP, BACKDROP_PREFIX, "backdrop", false),
});

/**
 * `blur-*` and `backdrop-blur-*`: the theme's `@blur` names (the bare root reads
 * `DEFAULT`), an arbitrary value, or the reset. `blur-none` composes via the
 * slot var rather than resetting the whole property, so it clears the blur and
 * leaves a sibling `grayscale` alone. A theme entry named `none` replaces the
 * reset rather than losing to it — every named scale resolves theme-first, and
 * RI-1124 warns at definition.
 */
function blur(chain: FilterChain): UtilityResolver {
	return (ctx) => {
		const token = readScale(ctx.theme.blur, ctx);
		if (token !== null) return chainSlot(chain, "blur", `blur(${token})`);
		if (ctx.value === FILTER_RESET) return chainSlot(chain, "blur", FILTER_SLOT_CLEARED);
		const arb = wholeCSS(ctx);
		return arb === null ? null : chainSlot(chain, "blur", `blur(${arb})`);
	};
}

/** `drop-shadow-*`: the shared shadow template, written into the filter chain. */
const DROP_SHADOW_READINGS: ShadowReadings = shadowFamily(DROP_SHADOW);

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
		// A drop shadow is a filter function, which has a reset and no colour slot
		// to reset: Tailwind has no `drop-shadow-initial` either.
		{
			roots: ["drop-shadow"],
			resolvers: [DROP_SHADOW_READINGS.own, colorReading(DROP_SHADOW_READINGS.color)],
			kinds: SHADOW_KINDS,
			whole: [SHADOW_NONE],
		},
		...ladderRows(FILTER_LADDERS),
		...ladderRows(FILTER_MEMBER_LADDERS),
		{ roots: ["blur"], resolvers: [blur(FILTER)], ...BLUR_VALUES },
		{ roots: ["backdrop-blur"], resolvers: [blur(BACKDROP)], ...BLUR_VALUES },
	],
	statics: FILTER_STATICS,
};
