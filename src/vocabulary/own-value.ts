/**
 * The families that read a value two ways — as their colour or as a value of
 * their own — and how each tells the two apart: one decision, read by every
 * reading of the family on both sides of the browser boundary.
 *
 * Several roots are a colour and something else: `border` is a width, `text` a
 * size, `shadow` a whole shadow, `from` a stop position. The engine's row for a
 * root and `ri()` both look at `border-[3px]` and `border-2`, and agree on which
 * reading each is by asking here: an arbitrary value through
 * {@link arbitraryRole}, a named one through {@link namedColorOrOwn}. What a
 * family's own value is ({@link OwnValue}) is named by the policy it is — the
 * types it takes, anything, or nothing — never by the family it came from, so
 * a family that reads like another states that rather than borrowing its name.
 *
 * Browser-safe, importing nothing but the vocabulary and the leaves: `ri()`
 * ships to the browser and cannot import the utility layer.
 */

import { readDimension } from "../css/numbers.js";
import type { ArbitraryParts } from "./arbitrary.js";
import { arbitraryValueKind } from "./colors.js";
import { BORDER_SIDE_ROOTS } from "./roots.js";
import {
	type ArbitraryValueType,
	DECIMAL_RE,
	INTEGER_RE,
	isValueOfType,
	NON_COLOR_TYPES,
} from "./value-types.js";

// ---------------------------------------------------------------------------
// An arbitrary value
// ---------------------------------------------------------------------------

/**
 * What a family reads as its own value, beside its colour:
 *
 * - `none`: nothing (`bg`, `accent`, `fill`). A value that is not ruled out as a
 *   colour is the colour, and the rest is nothing. What rules one out is a hint
 *   for another type, or a number with a unit, which is unambiguously not a
 *   colour: `accent-[50%]` and `bg-[3px]` compile to nothing. A `var()` or a
 *   `calc()` stays ambiguous, so `bg-(--brand)` is a colour.
 * - `any`: a whole value with no type to infer, such as a shadow or a mask
 *   stop's position: a value that reads as a colour is the colour, and
 *   everything else is the family's own.
 * - a list of types (vocabulary/value-types.ts): a value of those types, such
 *   as a border's width (`NON_COLOR_TYPES.border`). Everything else is the
 *   colour.
 */
export type OwnValue = "none" | "any" | readonly ArbitraryValueType[];

/**
 * Which of a family's readings an arbitrary value belongs to — its colour, its
 * own value, or, on a family with no value of its own, neither — given what the
 * family reads as its own (`own`). A `color` hint is always the colour, and any
 * other hint the family's own value. Unhinted, a bare `var()` is not a type, so
 * it is the colour on a family of types.
 *
 * A named value has no split, so its caller answers it first.
 */
export function arbitraryRole(parts: ArbitraryParts, own: OwnValue): "color" | "own" | null {
	const kind = arbitraryValueKind(parts);
	if (kind === "color") return "color";
	if (own === "any") return "own";
	const hinted = parts.hint !== null;
	if (own === "none") return hinted || readDimension(parts.written) !== null ? null : "color";
	return hinted || (kind === "other" && isValueOfType(parts.written, own)) ? "own" : "color";
}

// ---------------------------------------------------------------------------
// The roots that are a colour or a width
// ---------------------------------------------------------------------------

/**
 * One root that is a colour or a value of its own. `border-2` is a width and
 * `border-red-500` a colour; the engine's row for the root asks its colour and
 * its ladder in the order `first` gives, and `ri()` claims what the class
 * sets without running the engine, so both read the root's spec here.
 */
export interface ColorOrOwnRoot {
	/**
	 * What an arbitrary value is told from the colour by ({@link arbitraryRole}):
	 * the row's colour names it as its `own`, and `ri()` asks the same question
	 * of the same value.
	 */
	readonly own: OwnValue;
	/** What a value that is not the colour is: the reading `ri()` claims it by. */
	readonly reading: "width" | "thickness";
	/**
	 * The named value the root's ladder reads: an integer (`border-2`) or a
	 * decimal (`stroke-1.5`). A named value of neither shape and no colour is no
	 * class of the root's.
	 */
	readonly named: "integer" | "decimal";
	/**
	 * Which the row asks first for a named value: its colour, so a theme colour
	 * named `2` is the colour, or its ladder, so `2` is the width whatever the
	 * theme names.
	 */
	readonly first: "color" | "own";
	/**
	 * What `ri()` reads a named value as that is neither: a name no theme it
	 * knows calls a colour. The engine compiles such a name to no rule, but
	 * `ri()` may be merging against no theme at all (RI-2004), where
	 * `border-accent` is a guess — a width, so it conflicts with `border-2`.
	 * An outline's other names are its styles, statics answered before any root,
	 * so it guesses nothing.
	 */
	readonly otherwise: "color" | "own" | null;
}

const BORDER: ColorOrOwnRoot = {
	own: NON_COLOR_TYPES.border,
	reading: "width",
	named: "integer",
	first: "color",
	otherwise: "own",
};
const RING: ColorOrOwnRoot = {
	own: NON_COLOR_TYPES.ring,
	reading: "width",
	named: "integer",
	first: "own",
	otherwise: "own",
};

/** The colour-or-width roots, each read the way its engine row reads it. */
export const COLOR_OR_OWN_ROOTS: Readonly<Record<string, ColorOrOwnRoot>> = Object.freeze({
	border: BORDER,
	...Object.fromEntries(BORDER_SIDE_ROOTS.map((root) => [root, BORDER])),
	outline: {
		own: NON_COLOR_TYPES.outline,
		reading: "width",
		named: "integer",
		first: "color",
		otherwise: null,
	},
	stroke: {
		own: NON_COLOR_TYPES.stroke,
		reading: "width",
		named: "decimal",
		first: "color",
		otherwise: "color",
	},
	decoration: {
		own: NON_COLOR_TYPES.decoration,
		reading: "thickness",
		named: "integer",
		first: "own",
		otherwise: "own",
	},
	ring: RING,
	"ring-offset": RING,
	"inset-ring": RING,
});

/** The spec of a colour-or-width root, which the row for it must have. */
export function colorOrOwnRoot(root: string): ColorOrOwnRoot {
	const spec = COLOR_OR_OWN_ROOTS[root];
	if (spec === undefined) throw new Error(`${root} is not a colour-or-width root`);
	return spec;
}

/** Whether a named value has the shape a root's ladder reads. */
const NAMED_SHAPE: Readonly<Record<ColorOrOwnRoot["named"], RegExp>> = {
	integer: INTEGER_RE,
	decimal: DECIMAL_RE,
};

/**
 * Which a named value of a colour-or-width root is — the colour, the root's own
 * value, or neither — asked in the order the root's row asks, then guessed
 * (`otherwise`): `isColor` is whether the theme names it as a colour.
 */
export function namedColorOrOwn(
	spec: ColorOrOwnRoot,
	value: string,
	isColor: (value: string) => boolean,
): "color" | "own" | null {
	const own = NAMED_SHAPE[spec.named].test(value);
	if (spec.first === "own" && own) return "own";
	if (isColor(value)) return "color";
	return own ? "own" : spec.otherwise;
}
