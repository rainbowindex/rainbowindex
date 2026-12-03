/**
 * The type of a class value: a named number, and the value types a family's own
 * value is inferred by, the way Tailwind 4.3.3 infers them (`arbitraryRole`,
 * vocabulary/own-value.ts, decides between a family's own value and its colour).
 *
 * Part of the vocabulary: browser-safe, importing nothing but the vocabulary
 * and the leaves, because `ri()` ships to the browser and runs every predicate
 * here.
 */

import { CC_SPACE, CC_UNDERSCORE } from "../chars.js";
import { LENGTH_UNITS, readDimension, readNumber } from "../css/numbers.js";
import { hasMathFunction } from "../css/calls.js";
import { splitClassTopLevel } from "./grammar.js";

/**
 * A named integer (`2`) and a named decimal (`1.5`, or `1_5` where a dot cannot
 * be written). The resolvers read these to tell a width from a color
 * (`border-2`, `stroke-1.5`, `decoration-2`), and the merge has to read them
 * the same way, so both sides take the grammar from here rather than keeping a
 * copy each.
 */
export const INTEGER_RE = /^\d+$/;
export const DECIMAL_RE = /^\d+(?:[._]\d+)?$/;
/** A named integer that carries a sign of its own: `outline-offset--2`. */
export const SIGNED_INTEGER_RE = /^-?\d+$/;
/** A named ratio of two integers: `aspect-16/9`. */
export const RATIO_RE = /^(\d+)\/(\d+)$/;

/** The value types a width can be inferred as, in Tailwind's names. */
export type ArbitraryValueType = "length" | "number" | "percentage" | "line-width";

const PERCENT: ReadonlySet<string> = new Set(["%"]);
const RE_SPACING_FUNCTION = /^--spacing\(/i;

const isNumber = (value: string): boolean => readNumber(value) !== null || hasMathFunction(value);
const isPercentage = (value: string): boolean =>
	readDimension(value, PERCENT) !== null || hasMathFunction(value);
const isLength = (value: string): boolean =>
	readDimension(value, LENGTH_UNITS) !== null ||
	RE_SPACING_FUNCTION.test(value) ||
	hasMathFunction(value);

/** The words of a value, split where an unescaped `_` or a space stands outside parentheses. */
export function topLevelWords(value: string): string[] {
	return splitClassTopLevel(value, (code) => code === CC_UNDERSCORE || code === CC_SPACE);
}

const LINE_WIDTH_KEYWORDS: ReadonlySet<string> = new Set(["thin", "medium", "thick"]);

const TYPE_TESTS: Readonly<Record<ArbitraryValueType, (value: string) => boolean>> = {
	length: isLength,
	number: isNumber,
	percentage: isPercentage,
	"line-width": (value) =>
		topLevelWords(value).every(
			(word) => isLength(word) || isNumber(word) || LINE_WIDTH_KEYWORDS.has(word),
		),
};

/**
 * Whether `value`, as written, is one of `types` — read by the same tests the
 * inference below reads, with no hint and no colour to tell it from: for a
 * family whose own reading is a value of those types alone, such as a radial
 * mask's size (vocabulary/family-values.ts).
 */
export function isValueOfType(value: string, types: readonly ArbitraryValueType[]): boolean {
	return types.some((type) => TYPE_TESTS[type](value));
}

/**
 * Every family whose arbitrary value is either the family's own value or its
 * color, and the types that make it the former. This is the whole of what an
 * untyped arbitrary value means: outside these families a value has one
 * reading, and inside them the table decides.
 *
 * The types are the ones Tailwind 4.3.3 infers for the same roots, so an
 * unhinted value compiles to the same property here as it does there.
 *
 * - `border` (covering its sides), `outline` and `stroke`: the width.
 * - `decoration`: the thickness. It adds `number`, which Tailwind's list lacks,
 *   because a bare number is the thickness here, as `decoration-2` is, where
 *   Tailwind writes it into `text-decoration-color`.
 * - `text`: the font size. `text-[20px]` is a size and `text-[red]` a color.
 * - `gradient-stop`: the stop position of `from-*`, `via-*` and `to-*`.
 * - `ring`: the ring width of `ring-*`, `inset-ring-*` and `ring-offset-*`.
 *   Only a length — a percentage or a bare number is the color, which is what
 *   Tailwind reads `ring-[50%]` and `ring-[0]` as.
 */
export const NON_COLOR_TYPES: Readonly<
	Record<
		"border" | "outline" | "stroke" | "decoration" | "text" | "gradient-stop" | "ring",
		readonly ArbitraryValueType[]
	>
> = Object.freeze({
	border: ["line-width", "length"],
	outline: ["length", "number", "percentage"],
	stroke: ["number", "length", "percentage"],
	decoration: ["length", "percentage", "number"],
	text: ["length", "percentage"],
	"gradient-stop": ["length", "percentage"],
	ring: ["length"],
});
