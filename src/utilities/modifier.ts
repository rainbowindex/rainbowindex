/**
 * The `/modifier` a class may carry after its value — `bg-brand-500/50`,
 * `text-lg/7`, `bg-conic/oklab`, `shadow-md/20`.
 *
 * Splitting it off is one rule for every family and for `ri()`
 * (`splitModifier`, vocabulary/grammar.ts), and reading it as an alpha is one
 * rule for every family that takes one (`readAlphaModifier`): a bare number or
 * `@opacity` token, a bracketed value, or the `(--var)` shorthand. Colour
 * utilities mix that alpha into a colour (utilities/color.ts); the shadow
 * families set it as the alpha of the colour their value falls back to
 * (`alphaModifierText`), which is why the two spell the same modifier out
 * differently while agreeing on what it means.
 */

import { parseAlphaPercent, readAlpha } from "../css/alpha.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { arbitraryOpener, varShorthand } from "../vocabulary/grammar.js";
import { readBracketAfterSlash } from "../vocabulary/rule-text.js";
import { trimCSSWhitespace } from "../css/whitespace.js";

/**
 * The alpha a modifier names, as a clamped percentage number or as CSS text the
 * browser resolves, or null when it names none.
 */
export function readAlphaModifier(modifier: string, theme: ResolvedTheme): number | string | null {
	const token = trimCSSWhitespace(modifier);
	if (!token) return null;

	// Arbitrary bracket modifier: [50%], [.5], [calc(var(--opacity)*100%)]. A
	// number in any spelling normalizes like a named value; anything else is CSS
	// for the browser to resolve (var(), calc()).
	if (arbitraryOpener(token) === "[") {
		const inner = readBracketAfterSlash(token);
		return inner === null ? null : readAlpha(inner);
	}

	// CSS variable shorthand modifier: (--my-opacity)
	if (token.startsWith("(")) return varShorthand(token);

	// A declared `@opacity` token is a modifier whatever its value: the same
	// token in `opacity-{name}` emits its value verbatim, so `/name` must not
	// be the one place a `var()`-valued token stops working.
	if (Object.hasOwn(theme.opacity, token)) {
		return readAlpha(trimCSSWhitespace(theme.opacity[token]));
	}
	return parseAlphaPercent(token);
}

/**
 * The same alpha written for the alpha position of a colour — `50` → `50%`,
 * `[0.2]` → `20%`, `(--o)` → `var(--o)` — or null when the modifier names no
 * alpha, which is what makes `shadow-md/50x` emit nothing rather than a shadow
 * at the strength nobody asked for.
 *
 * Unlike the colour path's `color-mix()`, which multiplies an alpha into
 * whatever the colour already has, this one replaces it. So 100 is not the
 * identity here and is not short-circuited: `shadow-md/100` is the size's own
 * colour at full strength, where bare `shadow-md` bakes 10%.
 */
export function alphaModifierText(modifier: string, theme: ResolvedTheme): string | null {
	const alpha = readAlphaModifier(modifier, theme);
	if (alpha === null) return null;
	return typeof alpha === "number" ? `${alpha}%` : alpha;
}
