/**
 * The CSS keyword lists more than one reader asks — the CSS-wide keywords, the
 * functions that produce a colour, the math functions — and how a keyword is
 * compared ({@link keyword}). A leaf that reads only the character codes and
 * the word-table helper, so every layer from the font emitter to the shadow
 * slot factor can hold the one copy, and no two readers' lists can disagree.
 */

import { asciiLowercase } from "../chars.js";
import { wordList } from "../text.js";

/**
 * The CSS-wide keywords. A value that is one *is* the keyword, so nothing may
 * wrap it: `color-mix(in oklab, inherit 100%, transparent)` is not `inherit`,
 * it is invalid, and a font-family list cannot hold one either. Tailwind leaves
 * `shadow-inherit` unwrapped for the same reason.
 */
export const CSS_WIDE_KEYWORDS: ReadonlySet<string> = new Set([
	"initial",
	"inherit",
	"unset",
	"revert",
	"revert-layer",
]);

/**
 * Whether a value, already trimmed, is a CSS-wide keyword, which no alpha may
 * wrap. `css/alpha.ts` asks it before it writes a `color-mix()` — the one
 * place every surface that applies an alpha writes one, the shadow slot factor
 * included — and trims the value as CSS first.
 */
export function isCSSWideKeyword(value: string): boolean {
	return CSS_WIDE_KEYWORDS.has(keyword(value));
}

/**
 * Functions that produce a colour, by lowercase name. The shadow grammar reads
 * a layer's function names against it to find the colour position, and
 * `@color` reads a value's function name against it to keep the value as
 * written.
 */
export const COLOR_FUNCTIONS: ReadonlySet<string> = new Set([
	"color",
	"color-mix",
	"contrast-color",
	"device-cmyk",
	"hsl",
	"hsla",
	"hwb",
	"lab",
	"lch",
	"light-dark",
	"oklab",
	"oklch",
	"rgb",
	"rgba",
]);

/**
 * The CSS math functions, by name. css/calls.ts's `hasMathFunction` reads it,
 * for the vocabulary to infer a value's type, the operator spacer
 * (vocabulary/math-operators.ts) to know which parentheses to format inside, and
 * the shadow grammar takes its offset functions from it — one list, so a
 * function one of them knows is one all of them know.
 */
export const MATH_FUNCTIONS: readonly string[] = Object.freeze(
	wordList([
		"calc min max clamp mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp round",
	]),
);

/**
 * A CSS keyword as CSS compares one: ASCII case-insensitively, so `LINEAR` is
 * `linear`, and nothing past ASCII is folded — `bacKwards` written with the
 * Kelvin sign is not `backwards` ({@link asciiLowercase}). Each list here holds
 * its words in lower case, and so does every option that takes one of a set of
 * words.
 *
 * The comparison for every CSS word a reader matches against a lower-case
 * list: a keyword, a property's name, a unit, an at-rule's or a function's
 * name. Every reader that compares CSS text — the directive, theme, font,
 * scanner, project and integration readers included — folds through it rather
 * than `String#toLowerCase`, which folds past ASCII.
 */
export function keyword(text: string): string {
	return asciiLowercase(text);
}
