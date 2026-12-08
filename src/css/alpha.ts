/**
 * How an opacity is read: the CSS grammar of an alpha, as a clamped percentage
 * or as text for the browser to resolve. What it is mixed into is the theme's
 * (theme/color/color-mix.ts).
 *
 * An opacity has two spellings, by where it is written. A class name's bare
 * `/modifier` and a `@color` value's `/alpha` take {@link parseAlphaPercent}:
 * no sign and no exponent, which is what tells a `@color` alpha from the part
 * after a light/dark pair's slash. CSS text — a bracketed modifier, a declared
 * `@opacity` token and `--alpha()` — takes {@link readAlpha}: CSS's own number,
 * and anything else left for the browser to resolve.
 */

import { clamp, roundTo } from "../text.js";
import { CLASS_NUMBER, CSS_NUMBER } from "./numbers.js";

/**
 * Normalize a parsed numeric opacity to a percentage clamped to [0, 100].
 * Bare values ≤ 1 are fractions (0.5 → 50); values > 1 are already percent.
 * Rounded to 4 decimals — the fraction→percent multiply otherwise leaks float
 * artifacts (0.55 * 100 → 55.00000000000001) into the emitted color-mix().
 */
function clampAlphaPercent(num: number, isPercent: boolean): number {
	const percent = isPercent ? num : num > 1 ? num : num * 100;
	return clamp(roundTo(percent, 4), 0, 100);
}

/** An alpha spelled in a class name: `50`, `.5`, `0.50`, `12.5%` — no sign, no exponent. */
const ALPHA_TOKEN_RE = new RegExp(`^${CLASS_NUMBER}%?$`);

/** An alpha spelled as CSS text: any CSS `<number>` or `<percentage>`, sign and exponent included. */
const CSS_ALPHA_RE = new RegExp(`^${CSS_NUMBER}%?$`);

function readNumericAlpha(text: string, pattern: RegExp): number | null {
	if (!pattern.test(text)) return null;
	const isPercent = text.endsWith("%");
	return clampAlphaPercent(Number(isPercent ? text.slice(0, -1) : text), isPercent);
}

/**
 * Read a numeric alpha as a clamped percentage, or null when the text is not a
 * number.
 *
 * A pattern, not a `parseFloat` round-trip: `String(0.5)` is `"0.5"`, so a
 * round-trip would turn `.5`, `0.50` and `1.0` away as non-numbers and write
 * them into color-mix() verbatim — `color-mix(in oklab, red .5, transparent)`
 * is invalid, and the browser drops the whole declaration. And `parseFloat`
 * alone reads `50x` as 50.
 */
export function parseAlphaPercent(text: string): number | null {
	return readNumericAlpha(text, ALPHA_TOKEN_RE);
}

/**
 * {@link parseAlphaPercent} for an alpha written as CSS text, where CSS's own
 * number grammar applies: `-0.5` clamps to 0% and `5e1` is 50%, as a browser
 * would read them, instead of reaching color-mix() as invalid text. A class
 * name's bare `/modifier` keeps the narrower token spelling, so no new class
 * names start to compile.
 */
function parseCSSAlpha(text: string): number | null {
	return readNumericAlpha(text, CSS_ALPHA_RE);
}

/**
 * The alpha an opacity written as CSS text names: a clamped percentage for a
 * CSS number or percentage ({@link parseCSSAlpha}), the text itself for
 * anything else — `var()`, `calc()`, and a value that only starts like a
 * number, such as `50x` — for the browser to resolve, and null for no text at
 * all, which leaves the mix its implicit 50/50.
 *
 * The reading an arbitrary `/[…]` modifier, a declared `@opacity` token and
 * `--alpha()` take, so `50x` is never 50% on one of them and text on another.
 */
export function readAlpha(text: string): number | string | null {
	return text === "" ? null : (parseCSSAlpha(text) ?? text);
}
