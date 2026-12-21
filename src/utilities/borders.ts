/**
 * Border utilities — border-width, border-radius (rounded), divide, outline.
 * Every side and corner writes the logical property utilities/sides.ts
 * names for it.
 */

import { BORDER_DIR_PROPS, ROUNDED_CORNER, ROUNDED_SIDE } from "./sides.js";
import {
	BETWEEN_CHILDREN_SELECTOR,
	BETWEEN_REVERSE,
	type BetweenAxis,
	betweenChildren,
	reverseReading,
} from "./between.js";
import { BARE_VALUE, type Lands } from "./build.js";
import { readScale, type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import { multi, onEach, single, under, type UtilityResult } from "./result.js";
import { readSlot, type SlotRegistration } from "./slots.js";
import type { Ladder } from "./ladder.js";
import { staticTable } from "./static-table.js";
import {
	type Family,
	ladderReading,
	ladderRows,
	PARENT,
	type RootRow,
	type RowValues,
	resolverRows,
} from "./roots/types.js";
import { SIGNED_INTEGER_RE } from "../vocabulary/value-types.js";
import { BORDER_STYLES, spacingMultiple } from "./values.js";

// ---------------------------------------------------------------------------
// Static utilities
// ---------------------------------------------------------------------------

/**
 * The style an outline width is drawn with: the one an `outline-{style}` class
 * set, else solid.
 *
 * A width alone draws nothing. `outline-style` starts at `none`, and unlike
 * borders, which the preflight gives `border-style: solid`, nothing sets it
 * outside `:focus-visible` — so `outline-2 outline-red-500` rendered no outline
 * at all. Each width writes the style too, reading the slot the style classes
 * fill, so `outline-dashed outline-2` stays dashed in either order. Tailwind
 * does the same through `--tw-outline-style`.
 *
 * The slot is registered (utilities/slots.ts), `solid` until a class writes it,
 * so a child's `outline-2` never takes the style an ancestor wrote — under the
 * common `outline-none` reset it would draw nothing at all. The inline `, solid`
 * fallback carries the same default in a browser without `@property`.
 */
const OUTLINE_STYLE_SLOT: SlotRegistration = {
	name: "--ri-outline-style",
	syntax: '"*"',
	initial: "solid",
};
const OUTLINE_STYLE = readSlot(OUTLINE_STYLE_SLOT);

/** The outline's slots, for their registration (engine/support-blocks.ts). */
const OUTLINE_SLOTS: readonly SlotRegistration[] = Object.freeze([OUTLINE_STYLE_SLOT]);

function outlineWidth(width: string): UtilityResult {
	return multi(["outline-style", OUTLINE_STYLE], ["outline-width", width]);
}

function outlineStyle(style: string): UtilityResult {
	return multi([OUTLINE_STYLE_SLOT.name, style], ["outline-style", style]);
}

/** The slot a corner shape scales every radius by. */
const ROUNDED_SCALE_SLOT = "--ri-rounded-scale";

/**
 * The corner shapes `corner-*` names. Each resets `--ri-rounded-scale` to 1, so
 * an element that overrides the globally-configured shape does not inherit the
 * fallback compensation tuned for a different shape.
 */
const CORNER_SHAPES = ["round", "scoop", "bevel", "notch", "square", "squircle"];

/** A corner shape, named or arbitrary, and the scale reset it brings. */
function cornerShape(shape: string): UtilityResult {
	return multi(["corner-shape", shape], [ROUNDED_SCALE_SLOT, "1"]);
}

/**
 * The radii a `rounded-*` class names by keyword, which the radius reads when
 * the theme's `@rounded` holds neither name.
 */
const ROUNDED_KEYWORDS: Readonly<Record<string, string>> = Object.freeze({
	none: "0px",
	full: "calc(infinity * 1px)",
});

/** What a numeric radius is multiplied by: the compensation a corner shape
 *  resets ({@link cornerShape}) and `rounded-scale-*` sets. */
const ROUNDED_SCALE = `var(${ROUNDED_SCALE_SLOT}, 1)`;

const BORDER_STATICS = staticTable(
	[{ root: "border", property: "border-style", values: BORDER_STYLES }],
	{
		...Object.fromEntries(CORNER_SHAPES.map((shape) => [`corner-${shape}`, cornerShape(shape)])),
		// Outline — outline-hidden keeps the transparent-outline accessibility hack
		// (preserves a focus ring in forced-colors mode); outline-none is genuinely
		// "no outline style" (the v4 split).
		"outline-none": outlineStyle("none"),
		"outline-hidden": multi(["outline", "2px solid transparent"], ["outline-offset", "2px"]),
		...Object.fromEntries(
			["solid", "dashed", "dotted", "double"].map((style) => [
				`outline-${style}`,
				outlineStyle(style),
			]),
		),
		// A divider's style: the border style of every child but the last. A colour
		// is the colour's, and each axis is a root of its own (`divide-x`), because
		// its width is every integer.
		...Object.fromEntries(
			BORDER_STYLES.map((style) => [
				`divide-${style}`,
				under(BETWEEN_CHILDREN_SELECTOR, single("border-style", style)),
			]),
		),
	},
);

// ---------------------------------------------------------------------------
// Widths
// ---------------------------------------------------------------------------

/**
 * A width that is 1px bare and pixels as an integer, landing where `lands`
 * says: a border or one side, the outline (its style slot beside it), a
 * divider between children, a ring's shadow layer (effects/shadows.ts). On a
 * root it shares with a colour, an arbitrary value is the width only when it
 * is one — every other one is the colour's, which the root's row says
 * (roots/contested.ts).
 */
export const borderWidth = (lands: Lands): Ladder => ({
	property: lands,
	keywords: { [BARE_VALUE]: "1px" },
	int: "px",
});

/** The border, each side and the outline: the width each root shares with its
 *  colour (roots/contested.ts). Bare `outline` is a 1px width, drawn in the
 *  style slot's style (see OUTLINE_STYLE). */
export const BORDER_LADDERS: Readonly<Record<string, Ladder>> = Object.freeze({
	border: borderWidth("border-width"),
	...Object.fromEntries(
		Object.entries(BORDER_DIR_PROPS).map(([root, [property]]) => [root, borderWidth(property)]),
	),
	outline: borderWidth(outlineWidth),
});

/** `rounded-scale-*`, offered its keyword alone: a scale factor is no integer
 *  worth a completion. */
const ROUNDED_SCALE_STEPS: Ladder = {
	property: ROUNDED_SCALE_SLOT,
	keywords: { none: "1" },
	decimal: "",
	kinds: [],
};

/** `corner-[superellipse(2)]`: an arbitrary corner-shape value. */
const CORNER: Ladder = { property: cornerShape };

/** `outline-offset-*`: pixels, signed as written (`outline-offset--2`), or an
 *  arbitrary length; the leading `-` of the class negates either, as it does
 *  the plain `int`. */
const OUTLINE_OFFSET: Ladder = {
	property: "outline-offset",
	int: "px",
	negate: "calc",
	read: (value) => (SIGNED_INTEGER_RE.test(value) ? `${value}px` : null),
};

// ---------------------------------------------------------------------------
// Radii
// ---------------------------------------------------------------------------

function resolveRadius(ctx: UtilityContext): string | null {
	const { value } = ctx;
	// Theme radii come first so a consumer can replace a built-in keyword:
	// `@rounded { full: 30px; }` means rounded-full, and RI-1124 says so at
	// definition time. Same order every named scale uses.
	const token = readScale(ctx.theme.radii, ctx);
	if (token !== null) return token;
	if (Object.hasOwn(ROUNDED_KEYWORDS, value)) return ROUNDED_KEYWORDS[value];
	// A number is spacing steps, scaled for the corner shape: `rounded-4` is
	// `calc(4 * var(--spacing) * var(--ri-rounded-scale, 1))`.
	return spacingMultiple(value, ROUNDED_SCALE) ?? wholeCSS(ctx);
}

/**
 * A radius written into `properties`: the ones `rounded-*` or a side or corner
 * rounds. The bare root reads the theme's `DEFAULT` radius — the convention
 * `shadow` and `blur` follow (`readScale`) — and resolves to nothing without
 * one, which is what a theme that never named one should do.
 *
 * The theme's own `none` or `full` replaces the built-in `rounded-none` and
 * `rounded-full`: the radius reads the theme first, then the two keywords.
 */
const rounding =
	(properties: readonly string[]): UtilityResolver =>
	(ctx) => {
		const radius = resolveRadius(ctx);
		return radius === null ? null : onEach(properties, radius);
	};

/** Every side and corner of `rounded-*`, each bound to the properties it rounds. */
const ROUNDED_EDGES: Readonly<Record<string, UtilityResolver>> = Object.freeze(
	Object.fromEntries(
		Object.entries({ ...ROUNDED_SIDE, ...ROUNDED_CORNER }).map(([root, properties]) => [
			root,
			rounding(properties),
		]),
	),
);

/** A radius is offered the theme's radii and the spacing multiples a bare
 *  number reads, as on the spacing scale. */
const RADIUS_VALUES = { kinds: ["rounded"] } satisfies RowValues;

// ---------------------------------------------------------------------------
// Dividers
// ---------------------------------------------------------------------------

/**
 * A divider axis, a root of its own, bound to the border widths it draws
 * between children: its start and end edge, every child but the last weighted
 * by the axis's reverse flag (`betweenChildren`, as space-x/y). The flag is
 * read first; then bare is 1px, an integer is pixels, a bracket as written —
 * every integer, so the `int` kind samples the ladder and the row offers the
 * `divide-x-${number}` template. The bare axis and the flag are both whole
 * names the parser keeps.
 */
function divider(axis: BetweenAxis, [start]: readonly string[], [end]: readonly string[]): RootRow {
	return {
		roots: [`divide-${axis}`],
		resolvers: [
			reverseReading("divide", axis),
			ladderReading(borderWidth((amount) => betweenChildren("divide", axis, [start, end], amount))),
		],
		whole: [BARE_VALUE, BETWEEN_REVERSE],
	};
}

/**
 * The border family's own roots and statics: radii, corner shapes, dividers
 * and the outline offset. Widths share their roots with a colour, in the
 * contested section (roots/contested.ts).
 */
export const BORDERS: Family = {
	rows: [
		// The bare root's two keywords are whole names it claims.
		{
			roots: ["rounded"],
			resolvers: [rounding(["border-radius"])],
			...RADIUS_VALUES,
			claims: Object.keys(ROUNDED_KEYWORDS),
		},
		...resolverRows(ROUNDED_EDGES, RADIUS_VALUES),
		...ladderRows({ "rounded-scale": ROUNDED_SCALE_STEPS, corner: CORNER }),
		divider("x", BORDER_DIR_PROPS["border-s"], BORDER_DIR_PROPS["border-e"]),
		divider("y", BORDER_DIR_PROPS["border-bs"], BORDER_DIR_PROPS["border-be"]),
		// A theme colour named `offset-blue` makes `outline-offset-blue` an outline
		// colour: the `outline` row is read after the offset declines.
		{ roots: ["outline-offset"], resolvers: [ladderReading(OUTLINE_OFFSET), PARENT] },
	],
	statics: BORDER_STATICS,
	support: [{ id: "outline", registrations: OUTLINE_SLOTS }],
};
