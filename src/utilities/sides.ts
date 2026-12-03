/**
 * Which CSS properties each directional family writes, and the roots its sides
 * are spelled as.
 *
 * The utility generators emit their declarations from these maps
 * (utilities/spacing.ts, borders.ts), and the registration rows register their keys
 * as roots (utilities/roots/). `ri()`'s claims are generated from what the
 * generators emit, so they follow these maps through the engine; the border side
 * roots `ri()` reads come from `pnpm gen roots` (vocabulary/root-names.generated.ts).
 *
 * Every map below is built from one side table, so a side added to it is a side
 * every family has. Where each logical property lands physically, which the
 * `-physical-` infix writes, is the vocabulary's (vocabulary/properties.ts,
 * `LOGICAL_TO_PHYSICAL`), which the cascade reads too.
 */

import type { Position } from "../vocabulary/properties.js";

/**
 * Every side a class names, and the logical position it means. `""` is the
 * family's shorthand (`p`, `m`, `inset`). Logical by default: `l` and `r` are the
 * inline start and end, which is the left and right of a left-to-right page.
 */
const SIDES: Readonly<Record<string, Position | "">> = Object.freeze({
	"": "",
	x: "inline",
	y: "block",
	t: "block-start",
	b: "block-end",
	l: "inline-start",
	r: "inline-end",
	s: "inline-start",
	e: "inline-end",
	bs: "block-start",
	be: "block-end",
});

type PropertyMap = Readonly<Record<string, readonly string[]>>;

/**
 * One family's roots: the root itself for the `""` side, `<root><joiner><side>`
 * for the others, each writing the family's property at that position — `pt` is
 * `padding-block-start`, `border-t` is `border-block-start-width`.
 */
function sideMap(
	root: string,
	joiner: string,
	sides: readonly string[],
	property: (position: Position | "") => string,
): PropertyMap {
	const map: Record<string, readonly string[]> = {};
	for (const side of sides) {
		map[side === "" ? root : `${root}${joiner}${side}`] = Object.freeze([property(SIDES[side])]);
	}
	return Object.freeze(map);
}

const ALL_SIDES = Object.keys(SIDES);
const EDGES = ALL_SIDES.filter((side) => side !== "");

/** `padding` → `padding-block-start` at `block-start`, `padding` at `""`. */
const at =
	(property: string) =>
	(position: Position | ""): string =>
		position === "" ? property : `${property}-${position}`;

export const PADDING_MAP = sideMap("p", "", ALL_SIDES, at("padding"));
export const MARGIN_MAP = sideMap("m", "", ALL_SIDES, at("margin"));
export const SCROLL_MARGIN_MAP = sideMap("scroll-m", "", ALL_SIDES, at("scroll-margin"));
export const SCROLL_PADDING_MAP = sideMap("scroll-p", "", ALL_SIDES, at("scroll-padding"));

export const GAP_MAP: PropertyMap = Object.freeze({
	gap: ["gap"],
	"gap-x": ["column-gap"],
	"gap-y": ["row-gap"],
});

/**
 * `inset` spells its edges two ways: the physical-looking words `top`, `left`,
 * `start`, … as roots of their own, and the logical sides after `inset-`. The
 * words are logical too (`left` is the inline start).
 */
export const INSET_MAP: PropertyMap = Object.freeze({
	...sideMap("inset", "-", ["", "x", "y"], at("inset")),
	top: ["inset-block-start"],
	bottom: ["inset-block-end"],
	left: ["inset-inline-start"],
	right: ["inset-inline-end"],
	start: ["inset-inline-start"],
	end: ["inset-inline-end"],
	...sideMap("inset", "-", ["s", "e", "bs", "be"], at("inset")),
});

/** `border-<side>` → the side's width. The colour of the same side is
 *  {@link BORDER_SIDE_COLORS}. */
export const BORDER_DIR_PROPS = sideMap(
	"border",
	"-",
	EDGES,
	(position) => `border-${position}-width`,
);

/** `border-<side>` → the side's colour, the other reading of the same root. */
export const BORDER_SIDE_COLORS = sideMap(
	"border",
	"-",
	EDGES,
	(position) => `border-${position}-color`,
);

/** A corner's two logical ends: the block end first, as its property spells it. */
const CORNER_ENDS = ["start", "end"] as const;

/** The corners an edge touches, in the order the radius properties list them. */
function cornersOf(position: Position | ""): string[] {
	const corners: string[] = [];
	for (const block of CORNER_ENDS) {
		for (const inline of CORNER_ENDS) {
			if (position === `block-${block}` || position === `inline-${inline}`) {
				corners.push(`border-${block}-${inline}-radius`);
			}
		}
	}
	return corners;
}

/** `rounded-<side>` → the two corners on that side: every edge but the two axes, which have four. */
export const ROUNDED_SIDE: PropertyMap = Object.freeze(
	Object.fromEntries(
		EDGES.filter((side) => SIDES[side] !== "inline" && SIDES[side] !== "block").map((side) => [
			`rounded-${side}`,
			Object.freeze(cornersOf(SIDES[side])),
		]),
	),
);

/** `rounded-<corner>` → one corner: the two sides it joins, block side first. */
export const ROUNDED_CORNER: PropertyMap = Object.freeze(
	Object.fromEntries(
		Object.entries({
			tl: ["t", "l"],
			tr: ["t", "r"],
			bl: ["b", "l"],
			br: ["b", "r"],
			ss: ["bs", "s"],
			se: ["bs", "e"],
			es: ["be", "s"],
			ee: ["be", "e"],
		}).map(([corner, [block, inline]]) => {
			const [property] = cornersOf(SIDES[block]).filter((p) =>
				cornersOf(SIDES[inline]).includes(p),
			);
			return [`rounded-${corner}`, Object.freeze([property])];
		}),
	),
);
