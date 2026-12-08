/**
 * What one family reads a value as, where the family has more than one
 * reading and the colour is not the only other: a gradient stop's position, a
 * mask stop's position, a radial mask's size, a background image, a font
 * family. The resolvers that emit each reading and `ri()`, which claims its
 * property, both ask here, so a class the engine compiles to one property is
 * the class `ri()` claims that property for.
 *
 * Part of the vocabulary: browser-safe, importing nothing but the vocabulary,
 * because `ri()` ships to the browser and runs every predicate here.
 */

import { CC_COMMA, isDigitCode } from "../chars.js";
import { CSS_WHITESPACE_CLASS } from "../css/whitespace.js";
import { readNumber } from "../css/numbers.js";
import { hasMathFunction, isCallTo } from "../css/calls.js";
import type { ArbitraryParts } from "./arbitrary.js";
import { splitClassTopLevel } from "./grammar.js";
import { arbitraryRole } from "./own-value.js";
import {
	DECIMAL_RE,
	INTEGER_RE,
	isValueOfType,
	NON_COLOR_TYPES,
	topLevelWords,
} from "./value-types.js";

/**
 * Whether a `from-*`/`via-*`/`to-*` value is the stop's position rather than
 * its colour: a named percentage from 0 to 100, or an arbitrary value of the
 * family's types. `ri()` claims the position property by it; the colour
 * resolver writes the position {@link readGradientStopPosition} reads.
 *
 * `value` is the class value, and `parts` its split: the parse's for the
 * engine, the written value's for `ri()` (vocabulary/arbitrary.ts).
 */
export function isGradientPositionValue(value: string, parts: ArbitraryParts | null): boolean {
	if (value.endsWith("%")) {
		const digits = value.slice(0, -1);
		return INTEGER_RE.test(digits) && Number(digits) <= 100;
	}
	return parts !== null && arbitraryRole(parts, NON_COLOR_TYPES["gradient-stop"]) === "own";
}

/**
 * Whether a mask gradient stop (the part after `mask-…-from-`/`-to-`) is its
 * position rather than its colour. Broader than a gradient stop: a bare number
 * is a spacing multiple, a decimal percentage is as written, and an arbitrary
 * value of either spelling is a position unless it is the colour — hinted
 * `color`, or, unhinted, shaped as one; any other hint is the position, as on
 * every family with two readings. `value` and `parts` as for
 * {@link isGradientPositionValue}.
 */
export function isMaskStopPositionValue(value: string, parts: ArbitraryParts | null): boolean {
	if (DECIMAL_RE.test(value)) return true;
	if (value.endsWith("%")) return DECIMAL_RE.test(value.slice(0, -1));
	return parts !== null && arbitraryRole(parts, "any") === "own";
}

/** Shape and position keywords that mark a radial value as a whole image. */
const MASK_RADIAL_KEYWORD_RE = /\b(?:at|circle|ellipse|closest|farthest)\b/;
/** What a radial gradient's size is made of: `radial-gradient()`'s own grammar. */
const MASK_RADIAL_SIZE_TYPES = ["length", "percentage"] as const;

/**
 * Distinguish `mask-radial-[<size>]` (one or two lengths or percentages →
 * `--ri-mask-radial-size`) from `mask-radial-[<value>]` (a full radial-gradient
 * argument → `mask-image`). Shape/position keywords (`circle`, `ellipse`,
 * `at …`, `closest/farthest …`) mark the value as a full image, not a size.
 *
 * A length and a percentage are what every family's inference reads them as
 * (vocabulary/value-types.ts), so `mask-radial-[10foo]` is no size, and
 * `mask-radial-[calc(50%-1rem)]` is one. Read past a type hint, as the parser
 * reads past it before the engine sees the value: `parts` is the parse's split
 * for the engine (utilities/effects/masks.ts), the written value's for `ri()`.
 */
export function isMaskRadialSizeValue(parts: ArbitraryParts | null): boolean {
	if (parts === null || parts.modifier !== null || parts.written === "") return false;
	if (MASK_RADIAL_KEYWORD_RE.test(parts.written)) return false;
	const words = topLevelWords(parts.written).filter(Boolean);
	if (words.length === 0 || words.length > 2) return false;
	return words.every((word) => isValueOfType(word, MASK_RADIAL_SIZE_TYPES));
}

/** Image-shaped value: routes `bg-[<value>]` to `background-image` rather than `background-color`. */
const RE_IMAGE_VALUE = new RegExp(
	String.raw`^(?:url|image|image-set|cross-fade|element|paint|(?:repeating-)?(?:linear|radial|conic)-gradient)${CSS_WHITESPACE_CLASS}*\(`,
	"i",
);

/**
 * Whether a class value (`[url(/x.png)]`, `(image:--x)`,
 * `[image:linear-gradient(...)]`), split into `parts`, is the background image:
 * hinted `image`, or image-shaped past its hint, as written. The engine's `bg`
 * image resolver (utilities/color.ts) and the merge's `bg` reading ask it of the
 * same split.
 */
export function isImageValue(parts: ArbitraryParts | null): boolean {
	return parts !== null && (parts.hint === "image" || RE_IMAGE_VALUE.test(parts.written));
}

/**
 * Whether `font-[<value>]`, split into `parts`, is the family rather than the
 * weight — Tailwind v4's reading of the same value, so a class means here what
 * it means there. Hinted, the hint decides: `family-name` is the family, any
 * other the weight. Unhinted, a value that opens with `var(`, is a number, or
 * calls a math function is the weight; any other is the family when it is a
 * list of names, each a top-level comma apart, none starting with a digit, and
 * at least one not a `var()` — `font-[Inter]`, `font-[Georgia,_serif]`,
 * `font-['Inter']`, `font-[#f00]` — and otherwise the weight (`font-[1px]`,
 * `font-[1a,b]`). A value with a `/modifier` is neither.
 *
 * typography.ts emits by it and `ri()` claims by it, so the merge claims
 * `font-family` exactly when the engine emits it. The value is read undecoded,
 * as the merge has it: an underscore and the space it decodes to are both no
 * digit and no `var(`.
 */
export function isFontFamilyValue(parts: ArbitraryParts | null): boolean {
	if (parts === null) return false;
	if (parts.hint !== null) return parts.hint === "family-name";
	if (parts.modifier !== null) return false;
	const value = parts.written;
	// A number — `600`, `+5`, `.5`, `1e2` — or a math function's call, which
	// Tailwind reads as one: `calc(400+100)`.
	if (isCallTo(value, "var") || readNumber(value) !== null) return false;
	if (hasMathFunction(value)) return false;
	let names = 0;
	for (const name of splitClassTopLevel(value, (code) => code === CC_COMMA, "always")) {
		if (isDigitCode(name.charCodeAt(0))) return false;
		if (!isCallTo(name, "var")) names++;
	}
	return names > 0;
}
