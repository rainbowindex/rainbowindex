/**
 * SVG utilities — stroke-width, stroke-linecap, stroke-linejoin,
 * stroke-dasharray, stroke-dashoffset, stroke-miterlimit, stroke-opacity,
 * paint-order, vector-effect. The `fill` and `stroke` paints are colours
 * (utilities/color.ts).
 */

import { type Ladder, percentAsFraction } from "./ladder.js";
import { staticTable } from "./static-table.js";
import { type Family, ladderRows, STATIC } from "./roots/types.js";
import { STATICS_ONLY } from "./value-space.js";

/** The paint-order spellings: one, two or three layers, `-`-joined. */
const PAINT_ORDERS = [
	"normal",
	"stroke",
	"fill",
	"markers",
	"stroke-fill",
	"stroke-markers",
	"fill-stroke",
	"fill-markers",
	"markers-stroke",
	"markers-fill",
	"stroke-fill-markers",
	"stroke-markers-fill",
	"fill-stroke-markers",
	"fill-markers-stroke",
	"markers-stroke-fill",
	"markers-fill-stroke",
];

const SVG_STATICS = staticTable([
	{ root: "fill", property: "fill", values: ["none"] },
	{ root: "stroke", property: "stroke", values: ["none"] },
	{ root: "stroke-cap", property: "stroke-linecap", values: ["butt", "round", "square"] },
	{
		root: "stroke-join",
		property: "stroke-linejoin",
		values: ["arcs", "bevel", "miter", "miter-clip", "round"],
	},
	// Named dash patterns
	{
		root: "stroke-dash",
		property: "stroke-dasharray",
		values: {
			none: "none",
			dotted: "1 3",
			dashed: "4 4",
			long: "8 4",
			dense: "2 2",
			loose: "6 6",
			"dot-dash": "8 4 2 4",
		},
	},
	{
		root: "paint",
		property: "paint-order",
		values: Object.fromEntries(PAINT_ORDERS.map((order) => [order, order.replaceAll("-", " ")])),
	},
	{
		root: "vector",
		property: "vector-effect",
		values: ["none", "non-scaling-stroke", "non-scaling-size", "non-rotation", "fixed-position"],
	},
]);

/**
 * `stroke-{n}`: the width half of a root it shares with the `stroke` paint —
 * `stroke-[3px]`, `stroke-[1.5]`, `stroke-1.5`, `stroke-6_4`. Any other arbitrary
 * value is the paint, which is the colour's: the root's row says which
 * (roots/contested.ts).
 */
export const STROKE_WIDTH: Ladder = { property: "stroke-width", decimal: "" };

const SVG_LADDERS = {
	// Underscores in a pattern were already decoded to spaces; `\_` stays literal.
	"stroke-dash": { property: "stroke-dasharray" },
	"stroke-offset": { property: "stroke-dashoffset", decimal: "" },
	"stroke-miter": { property: "stroke-miterlimit", decimal: "" },
	// stroke-opacity-50 → 0.5, up to 1. It reads no `@opacity` token: the opacity
	// kind offers the percentages a project named.
	"stroke-opacity": {
		property: "stroke-opacity",
		int: percentAsFraction(100),
		kinds: ["opacity", "percent"],
	},
} as const satisfies Record<string, Ladder>;

/**
 * The SVG roots and statics. `stroke` and `fill`, which are colours first, are
 * in the contested section (roots/contested.ts).
 */
export const SVG: Family = {
	rows: [
		...ladderRows(SVG_LADDERS),
		// Statics only. They are roots so their names are looked up before the
		// `stroke` colour reads them: a theme colour called `cap-round` does not
		// make `stroke-cap-round` a stroke.
		{ roots: ["stroke-cap", "stroke-join"], resolvers: [STATIC], kinds: STATICS_ONLY },
	],
	statics: SVG_STATICS,
};
