/**
 * Whether an arbitrary value is a family's colour or its own value: one decision,
 * read by every reading of the family on both sides of the browser boundary.
 *
 * Several roots are a colour and something else: `border` is a width, `text` a
 * size, `shadow` a whole shadow, `from` a stop position. The colour resolver,
 * the family's own resolver and `ri()` all look at `border-[3px]`, and they agree
 * on which reading it is by asking {@link arbitraryRole}. In the engine a
 * registration row names the family (utilities/roots/types.ts, `ColorTarget`);
 * in `ri()` the root's reading does (merge/resolve.ts).
 *
 * In the vocabulary because both layers ask it and it reads nothing but the
 * vocabulary: `ri()` ships to the browser and cannot import the utility layer.
 */

import { readDimension } from "../css/numbers.js";
import type { ArbitraryParts } from "./arbitrary.js";
import { arbitraryValueKind } from "./colors.js";
import { isValueOfType, NON_COLOR_TYPES } from "./value-types.js";

/**
 * What a family reads as its own value, beside its colour:
 *
 * - `none`: nothing (`bg`, `accent`, `fill`). A value that is not ruled out as a
 *   colour is the colour, and the rest is nothing. What rules one out is a hint
 *   for another type, or a number with a unit, which is unambiguously not a
 *   colour: `accent-[50%]` and `bg-[3px]` compile to nothing. A `var()` or a
 *   `calc()` stays ambiguous, so `bg-(--brand)` is a colour.
 * - a key of NON_COLOR_TYPES: a value of those types (a border width, a text
 *   size, a gradient stop's position). Everything else is the colour.
 * - `shadow`: a whole shadow, which has no type to infer, so a value that reads
 *   as a colour is the colour and everything else is the shadow.
 */
export type OwnValueName = "none" | "shadow" | keyof typeof NON_COLOR_TYPES;

/**
 * Which of `family`'s readings an arbitrary value belongs to: its colour, its own
 * value, or, on a family with no value of its own, neither. A `color` hint is
 * always the colour, and any other hint the family's own value. Unhinted, a bare
 * `var()` is not a type, so it is the colour on a family of types.
 *
 * A named value has no split, so its caller answers it first.
 */
export function arbitraryRole(parts: ArbitraryParts, family: OwnValueName): "color" | "own" | null {
	const kind = arbitraryValueKind(parts);
	if (kind === "color") return "color";
	if (family === "shadow") return "own";
	const hinted = parts.hint !== null;
	if (family === "none") return hinted || readDimension(parts.written) !== null ? null : "color";
	return hinted || (kind === "other" && isValueOfType(parts.written, NON_COLOR_TYPES[family]))
		? "own"
		: "color";
}
