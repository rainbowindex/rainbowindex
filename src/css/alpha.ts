/**
 * Alpha → color-mix(): how an opacity is read, and the mix it is written into.
 *
 * An opacity has two spellings, by where it is written. A class name's bare
 * `/modifier` and a `@color` value's `/alpha` take {@link parseAlphaPercent}:
 * no sign and no exponent, which is what tells a `@color` alpha from the part
 * after a light/dark pair's slash. CSS text — a bracketed modifier, a declared
 * `@opacity` token and `--alpha()` — takes {@link readAlpha}: CSS's own number,
 * and anything else left for the browser to resolve.
 *
 * Every surface that applies an alpha writes it through {@link mixColorAlpha}:
 * the utility alpha-modifier path (utilities/modifier.ts, utilities/color.ts),
 * `--alpha()` (theme/functions.ts), a `@color` value (directives/color-entry-value.ts)
 * and the shadow families' alpha slot (utilities/effects/shadow-slots.ts).
 */

import { trimCSSWhitespace } from "../chars.js";
import { isCSSWideKeyword } from "./keywords.js";
import { CLASS_NUMBER, CSS_NUMBER } from "./numbers.js";

/**
 * Normalize a parsed numeric opacity to a percentage clamped to [0, 100].
 * Bare values ≤ 1 are fractions (0.5 → 50); values > 1 are already percent.
 * Rounded to 4 decimals — the fraction→percent multiply otherwise leaks float
 * artifacts (0.55 * 100 → 55.00000000000001) into the emitted color-mix().
 */
function clampAlphaPercent(num: number, isPercent: boolean): number {
	const percent = isPercent ? num : num > 1 ? num : num * 100;
	return Math.min(100, Math.max(0, Math.round(percent * 10000) / 10000));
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

/**
 * Emit the canonical alpha color-mix(), or null when there is no mix to write:
 * the colour is a CSS-wide keyword, and an alpha on one has no reading.
 *
 * `inherit`, `initial`, `unset`, `revert` and `revert-layer` are not `<color>`s
 * — a value that is one *is* the keyword — so `color-mix(in oklab, inherit 50%,
 * transparent)` is invalid CSS, and a browser drops the declaration holding it.
 * Refusing here rather than at each surface is what makes every surface that
 * applies an alpha agree: a colour utility's `/modifier`, `--alpha()`, a
 * `@color` value and a shadow's alpha slot all asked for a mix and all wrote
 * that. What each does with the refusal is its own — a utility emits no rule,
 * as Tailwind emits none for `shadow-inherit/50`, and a declaration keeps the
 * keyword, which is the value the author wrote.
 *
 * Numeric alphas are percentages (100 → the color itself, no mix); strings pass
 * through verbatim for the browser to resolve (var()/calc()); null writes the
 * mix with no percentage, which CSS reads as 50/50.
 */
export function mixColorAlpha(color: string, alpha: number | string | null): string | null {
	if (isCSSWideKeyword(trimCSSWhitespace(color))) return null;
	if (alpha === null) return `color-mix(in oklab, ${color}, transparent)`;
	if (typeof alpha === "number") {
		if (alpha >= 100) return color;
		return `color-mix(in oklab, ${color} ${alpha}%, transparent)`;
	}
	return `color-mix(in oklab, ${color} ${alpha}, transparent)`;
}
