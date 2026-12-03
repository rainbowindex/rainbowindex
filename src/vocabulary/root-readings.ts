/**
 * The roots that are a colour or a width: how each tells the two apart, stated
 * once for both layers that ask.
 *
 * `border-2` is a width and `border-red-500` a colour, and two layers have to
 * agree on which a value is: the engine's row for the root, which asks its
 * colour and its width ladder in some order (utilities/roots/contested.ts,
 * effects.ts), and `ri()`, which claims what the class sets without running the
 * engine (merge/resolve.ts). Both read this table, so they cannot disagree on
 * which reading comes first for `stroke` or the rings: a row's colour names
 * `own` as the value it is told from, and its resolvers come in the order
 * `first` gives; `ri()` reads a named value through {@link namedColorOrOwn}.
 *
 * Browser-safe, importing nothing but the vocabulary: `ri()` ships to the
 * browser and reads this.
 */

import type { OwnValueName } from "./own-value.js";
import { DECIMAL_RE, INTEGER_RE } from "./value-types.js";
import { BORDER_SIDE_ROOTS } from "./roots.js";

/** One root that is a colour or a value of its own. */
export interface ColorOrOwnRoot {
	/**
	 * What an arbitrary value is told from the colour by (vocabulary/own-value.ts,
	 * `arbitraryRole`): the row's colour names it as its `own`, and `ri()` asks
	 * the same question of the same value.
	 */
	readonly own: OwnValueName;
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
	own: "border",
	reading: "width",
	named: "integer",
	first: "color",
	otherwise: "own",
};
const RING: ColorOrOwnRoot = {
	own: "ring",
	reading: "width",
	named: "integer",
	first: "own",
	otherwise: "own",
};

/** The colour-or-width roots, each read the way its engine row reads it. */
export const COLOR_OR_OWN_ROOTS: Readonly<Record<string, ColorOrOwnRoot>> = Object.freeze({
	border: BORDER,
	...Object.fromEntries(BORDER_SIDE_ROOTS.map((root) => [root, BORDER])),
	outline: { own: "outline", reading: "width", named: "integer", first: "color", otherwise: null },
	stroke: { own: "stroke", reading: "width", named: "decimal", first: "color", otherwise: "color" },
	decoration: {
		own: "decoration",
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
