/**
 * The colour reading every family whose value is a colour shares (`text-*`,
 * `bg-*`, `border-*` and its sides, `outline-*`, `accent-*`, `caret-*`,
 * `fill-*`, `stroke-*`, `placeholder-*`, `divide-*`, `decoration-*`, the
 * shadows, rings, gradient and mask stops): the colour a value names, with its
 * `/modifier`, and where a row writes it. The gradients and the `bg-*` keyword
 * statics are the background family's (utilities/backgrounds.ts).
 */

import { mixColorAlpha } from "../css/alpha.js";
import { colorToken, colorVariable, colorVariables } from "../theme/colors.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { isBracketed } from "../vocabulary/grammar.js";
import { arbitraryRole, type OwnValueName } from "../vocabulary/own-value.js";
import { SPECIAL_COLORS } from "../vocabulary/colors.js";
import { isImageValue } from "../vocabulary/family-values.js";
import { type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import { type Lands, land, single, under, type UtilityResult } from "./result.js";
import { readAlphaModifier } from "./modifier.js";

// ---------------------------------------------------------------------------
// Color resolution
// ---------------------------------------------------------------------------

/**
 * The colour with its `/modifier` applied, or null when the modifier is there
 * but says nothing an alpha can be read from (`/50x`, `/abc`, `/(foo)`, `/[]`),
 * or when the colour is a CSS-wide keyword an alpha cannot modify
 * (`shadow-inherit/50`, `bg-[revert]/50` — see `mixColorAlpha`).
 *
 * Ignoring it would emit the base colour at full opacity: `bg-red-500/50x` — a
 * typo for `/50` — would paint a solid background where the author asked for a
 * half-transparent one, with no warning and nothing in the output to notice.
 * Tailwind emits no rule for any of those spellings either, and a class that
 * produces nothing is the one failure a person sees immediately.
 */
function applyAlpha(color: string, alpha: string | null, theme: ResolvedTheme): string | null {
	if (alpha === null) return color;
	const result = readAlphaModifier(alpha, theme);
	if (result === null) return null;
	return mixColorAlpha(color, result);
}

/**
 * The colour a value names before its `/modifier`, or null. An arbitrary value is
 * the colour only where it is not the family's own (`own`,
 * vocabulary/own-value.ts): `text-[20px]` is typography's font size and `text-[red]`
 * this module's colour, and a family with no value of its own (`bg-[length:…]`)
 * leaves what is not a colour to a sibling.
 */
function baseColor(ctx: UtilityContext, own: OwnValueName): string | null {
	const { base, css, parts, theme } = ctx;
	if (parts !== null && isBracketed(base)) {
		return arbitraryRole(parts, own) === "color" ? css : null;
	}

	const special = SPECIAL_COLORS[base];
	if (special !== undefined) return special;

	// A name the theme writes a variable for reads it, by the precedence every
	// reader of a token follows (theme/colors.ts, `colorToken`): an entry of its
	// own, or a stop of a ramp (`red-500`), whose stop is the grammar the merge
	// reads too. A ramp writes only its stops, and an alias whose chain ends
	// nowhere writes nothing, so neither is a colour bare. A pole is written by
	// every theme but answers a class only where the theme holds it.
	const token = colorToken(theme.colors, base);
	if (token !== null && token.kind !== "pole") return colorVariable(base);

	// A keyword (transparent, currentColor, inherit), or an alias ending on one,
	// has no variable, and is inlined.
	const written = colorVariables(theme.colors, base);
	return written?.shape === "inline" && written.target.type === "keyword"
		? written.target.value
		: null;
}

/** The CSS colour a class's value names, with its `/modifier` applied, or null. */
function resolveColor(ctx: UtilityContext, own: OwnValueName): string | null {
	const color = baseColor(ctx, own);
	return color === null ? null : applyAlpha(color, ctx.modifier, ctx.theme);
}

/**
 * Where a row's colour lands, and what the row reads as its own value beside
 * it (vocabulary/own-value.ts) — the one place a contested root says which of
 * its readings an arbitrary value belongs to. Its colour reading writes the
 * colour, its ladder reads the own value, and both ask `arbitraryRole` with
 * this one `own`, so neither takes a value the other also takes:
 * `border-[3px]` is the width, `border-[red]` the colour, and `border-(--x)`
 * the colour, whichever reading is asked first.
 */
export interface ColorTarget {
	/**
	 * Where the colour lands: the property it is written to (`border-color`, a
	 * side's colour longhand), or a builder for a family that writes it around a
	 * chain — a shadow colour multiplied by its alpha slot, a ring's colour slot,
	 * a gradient stop and the stop list that reads it.
	 */
	readonly property: Lands;
	/** What the root reads as its own value beside the colour, by family. */
	readonly own: OwnValueName;
	/**
	 * The nested selector the colour is written under, for a root whose colour
	 * is not the element's own (`UtilityResult.nestedSelector`): a placeholder's
	 * text, a divider between children.
	 */
	readonly under?: string;
}

/**
 * A root's colour: the colour the value names, written where the row's
 * `ColorTarget` says — what a row's `COLOR` reading is (roots/types.ts) — on the
 * element, or under the nested selector it names. `own` is the root's own value
 * beside the colour, which the row states once and its other reading of an
 * arbitrary value reads too — a border's width, a text size, a ring's width, a
 * whole shadow — so an arbitrary value is exactly one of the two.
 *
 * A placeholder's colour is written under `&::placeholder`: on the element it
 * would recolour the value the user typed, which looks right in a screenshot
 * and is wrong in use. A divider's is written under the between-children
 * selector, and is asked after the divider styles on its root
 * (roots/contested.ts), so `divide-solid` is the style whatever the theme
 * names, and `divide-solid-500` a colour.
 */
export function colorInto({ property, own, under: selector }: ColorTarget): UtilityResolver {
	return (ctx) => {
		if (!ctx.value) return null;
		const resolved = resolveColor(ctx, own);
		if (resolved === null) return null;
		const result = land(property, resolved);
		return selector === undefined ? result : under(selector, result);
	};
}

/**
 * `bg-(image:<custom-property>)` and `bg-[<image>]`: `background-image`, asked
 * before the colour so an image-shaped value is never read as one.
 */
export function resolveBgImage(ctx: UtilityContext): UtilityResult | null {
	const image = wholeCSS(ctx);
	return image === null || !isImageValue(ctx.parts) ? null : single("background-image", image);
}
