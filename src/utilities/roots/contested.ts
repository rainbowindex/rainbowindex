/**
 * The contested roots: names two families both read, and the order they are
 * read in, stated once.
 *
 * Each is one row with its whole resolver list, and the static lookup's place
 * in it ({@link STATIC}) is written out, so which family wins a name is stated
 * rather than left to where rows fall in a table.
 *
 * Each row that reads a colour says where it lands and what the root reads as
 * its own value beside it ({@link ColorTarget}): the colour and the row's
 * ladder both read that one answer, so `border-[3px]` is the width and
 * `border-[red]` the colour whichever is asked first.
 *
 * Two orders recur. A family whose statics are its own keywords asks them
 * first: `text-center` is the alignment before it is a theme size called
 * `center`, and `decoration-solid` the style before a colour called `solid`. A
 * colour-first family asks the colour first: `bg-fixed`, `border-solid` and
 * `outline-none` are a theme colour of that name before they are the keyword.
 */

import { BORDER_DIR_PROPS, BORDER_SIDE_COLORS } from "../sides.js";
import { BORDER_LADDERS } from "../borders.js";
import { resolveBgImage } from "../color.js";
import { BETWEEN_CHILDREN_SELECTOR } from "../between.js";
import { STROKE_WIDTH } from "../svg.js";
import { textSize } from "../text-size.js";
import { DECORATION_THICKNESS } from "../typography.js";
import {
	colorOrWidthReadings,
	colorReading,
	type Family,
	type RootRow,
	type RowValues,
	STATIC,
} from "./types.js";
import type { ColorTarget } from "../color.js";
import { COLOR_KINDS, type ValueSpaceKind } from "../value-space.js";
import { NON_COLOR_TYPES } from "../../vocabulary/value-types.js";

const COLOR_OR_WIDTH: readonly ValueSpaceKind[] = [...COLOR_KINDS, "int"];
/** A colour or a width: the colours, and every number as the width. */
const COLOR_OR_WIDTH_VALUES = { kinds: COLOR_OR_WIDTH } satisfies RowValues;

/** A colour-only root: its colour lands in `property`, and it has no value of its own. */
const colorOnly = (root: string, property: string): RootRow => ({
	roots: [root],
	resolvers: [colorReading({ property, own: "none" }), STATIC],
});

/** The text colour, beside a size whose arbitrary value is a length or a percentage. */
const TEXT: ColorTarget = { property: "color", own: NON_COLOR_TYPES.text };

/** The border and each side: the colour longhand each writes beside its width. */
const BORDER_COLORS: Readonly<Record<string, string>> = {
	border: "border-color",
	...Object.fromEntries(
		Object.entries(BORDER_SIDE_COLORS).map(([root, [property]]) => [root, property]),
	),
};

/** The contested rows, each stating the order its families are read in. */
export const CONTESTED: Family = {
	rows: [
		// Statics first: typography's keywords, then its size, then the colour.
		{
			roots: ["text"],
			resolvers: [STATIC, textSize(TEXT.own), colorReading(TEXT)],
			kinds: ["text-size"],
		},
		{
			roots: ["decoration"],
			resolvers: colorOrWidthReadings(
				"decoration",
				{ property: "text-decoration-color" },
				DECORATION_THICKNESS,
				true,
			),
			...COLOR_OR_WIDTH_VALUES,
		},
		// Colour first. An image-shaped value is never a colour, and the `bg-*`
		// keywords come last, after a theme colour of the same name.
		{
			roots: ["bg"],
			resolvers: [
				resolveBgImage,
				colorReading({ property: "background-color", own: "none" }),
				STATIC,
			],
		},
		...["border", ...Object.keys(BORDER_DIR_PROPS)].map(
			(root): RootRow => ({
				roots: [root],
				resolvers: colorOrWidthReadings(
					root,
					{ property: BORDER_COLORS[root] },
					BORDER_LADDERS[root],
					true,
				),
				...COLOR_OR_WIDTH_VALUES,
			}),
		),
		{
			roots: ["outline"],
			resolvers: colorOrWidthReadings(
				"outline",
				{ property: "outline-color" },
				BORDER_LADDERS.outline,
				true,
			),
			...COLOR_OR_WIDTH_VALUES,
		},
		{
			roots: ["stroke"],
			resolvers: colorOrWidthReadings("stroke", { property: "stroke" }, STROKE_WIDTH, true),
			...COLOR_OR_WIDTH_VALUES,
		},
		colorOnly("fill", "fill"),
		colorOnly("accent", "accent-color"),
		colorOnly("caret", "caret-color"),
		// A divider's colour, after its styles, which are statics: `divide-solid` is
		// the style whatever the theme names, while a theme colour called `solid` is
		// still `divide-solid-500`. Each axis is a root of its own.
		{
			roots: ["divide"],
			resolvers: [
				colorReading({ property: "border-color", own: "none", under: BETWEEN_CHILDREN_SELECTOR }),
			],
		},
	],
};
