/**
 * How a colour is written with an alpha: the one `color-mix()` every surface
 * that applies an opacity writes — a colour utility's `/modifier`, `--alpha()`,
 * a `@color` value's `/alpha` and a shadow's alpha slot. How the opacity is
 * read is the CSS grammar's (css/alpha.ts); what it is mixed into is this.
 */

import { trimCSSWhitespace } from "../../css/whitespace.js";
import { isCSSWideKeyword } from "../../css/keywords.js";

/**
 * Emit the canonical alpha color-mix(), or null when there is no mix to write:
 * the colour is a CSS-wide keyword, and an alpha on one has no reading.
 *
 * `inherit`, `initial`, `unset`, `revert` and `revert-layer` are not `<color>`s
 * — a value that is one *is* the keyword — so `color-mix(in oklab, inherit 50%,
 * transparent)` is invalid CSS, and a browser drops the declaration holding it.
 * Refusing here rather than at each surface is what makes every surface that
 * applies an alpha agree. What each does with the refusal is its own — a
 * utility emits no rule, as Tailwind emits none for `shadow-inherit/50`, and a
 * declaration keeps the keyword, which is the value the author wrote.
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
