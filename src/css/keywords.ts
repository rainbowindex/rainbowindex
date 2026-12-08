/**
 * The CSS keyword lists more than one reader asks — the CSS-wide keywords, the
 * functions that produce a colour, the math functions — each in lower case, so
 * a reader folds a word with `asciiLowercase` before it looks one up: CSS
 * compares keywords ASCII case-insensitively. A leaf that reads only the
 * character codes and the word-table helper, so every layer can hold the one
 * copy, and no two readers' lists can disagree.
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

/** Whether a value, already trimmed, is a CSS-wide keyword, which nothing may wrap. */
export function isCSSWideKeyword(value: string): boolean {
	return CSS_WIDE_KEYWORDS.has(asciiLowercase(value));
}

/** Functions that produce a colour, by lowercase name. */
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
 * The CSS math functions, by name: one list, so a function one reader knows
 * is one every reader knows.
 */
export const MATH_FUNCTIONS: readonly string[] = Object.freeze(
	wordList([
		"calc min max clamp mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp round",
	]),
);
