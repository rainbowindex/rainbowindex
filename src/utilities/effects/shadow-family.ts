/**
 * The shadow family template: what every family that draws a whole shadow
 * value reads — its reset, its colour reset, an arbitrary shadow and, where it
 * has one, a theme token, each tinted by a `/alpha` — and its colour beside
 * it, multiplied by the family's alpha slot. A family states only where its
 * value lands ({@link ShadowFamilySpec}); {@link shadowRow} builds the whole
 * registration row from that, so a family's value space cannot disagree with
 * what its reading answers.
 */

import { type MultipliedColorSlot, withAlphaSlotFactor } from "./shadow-slots.js";
import { withShadowColorSlotLayers } from "./shadow-layer.js";
import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import type { OwnValue } from "../../vocabulary/own-value.js";
import type { ColorTarget } from "../color.js";
import { alphaSlotOf } from "../color-slots.js";
import { ownCSS, readScale, type UtilityResolver } from "../context.js";
import { withAlpha } from "../custom-suffix.js";
import { alphaModifierText } from "../modifier.js";
import { single, type UtilityResult } from "../result.js";
import { colorReading, type RootRow, type RowReading } from "../roots/types.js";

/** The value every shadow family answers as its reset. */
const SHADOW_NONE = "none";

/** The value that unsets a family's colour slot, where the family has one ({@link ShadowFamilySpec.initial}). */
const SHADOW_INITIAL = "initial";

/** Everything that distinguishes one shadow family from another. */
export interface ShadowFamilySpec {
	/** The family's `none` reset. Not a shadow anyone can colour, so it bypasses
	 *  the colour slot — `0 0 #0000` would otherwise gain a fallback nothing can
	 *  use. A result rather than a layer, because what a reset writes is the
	 *  family's to decide: a transparent box-shadow layer, `text-shadow: none`,
	 *  or a cleared filter slot. */
	readonly none: () => UtilityResult;
	/**
	 * The slot a colour class writes, which the family's sizes read. One of the
	 * slots the engine multiplies by an alpha slot, by type, so the alpha a size
	 * class sets lands on its fallback ({@link MultipliedColorSlot}).
	 */
	readonly colorVar: MultipliedColorSlot;
	/**
	 * Whether `<family>-initial` is a spelling this family has.
	 *
	 * It unsets the family's colour var so the shadow value's own baked-in
	 * colour applies again — used under a variant, as in `shadow-red-500
	 * dark:shadow-initial`. Tailwind registers it for box, inset and text
	 * shadows and not for drop-shadow.
	 */
	readonly initial: boolean;
	/**
	 * Layers, not one string: `drop-shadow()` takes exactly one shadow, so a
	 * two-layer value has to become two space-separated calls rather than one
	 * call with two arguments. Each family joins them as its property needs.
	 */
	readonly wrap: (layers: readonly string[]) => UtilityResult;
	/**
	 * The theme scale the family reads first, where it has one: the size a class
	 * names, read without its `/alpha` — `shadow-md/20` is the `md` token at
	 * 20%, and `shadow/20` the `DEFAULT` one — so a bare root with a modifier is
	 * a class of the family. Read before the resets, so a token named `none`
	 * replaces the built-in reset instead of being silently dropped.
	 */
	readonly tokens?: (theme: ResolvedTheme) => Readonly<Record<string, string>>;
}

/**
 * What a shadow family reads as its own value beside its colour: a whole
 * shadow, which has no arbitrary value type to infer, so anything that reads as
 * a colour is the colour and the rest is the shadow — `shadow-[red]` is the
 * colour, `shadow-[0_0_2px_red]` the shadow (vocabulary/own-value.ts). Read by
 * the family's own value and its row's colour alike, so the two never both take
 * a value.
 */
const SHADOW_OWN = "any" satisfies OwnValue;

/**
 * Where a shadow colour class's colour lands: multiplied by the family's alpha
 * slot, which is where a size class's `/alpha` lands.
 *
 * `shadow-md/20 shadow-red-500/50` is red at 10% because of this — the two alphas
 * multiply, as they do in Tailwind, instead of the size's replacing the colour's.
 */
function shadowColor({ colorVar }: ShadowFamilySpec): ColorTarget {
	return {
		property: (color) => single(colorVar, withAlphaSlotFactor(color, alphaSlotOf(colorVar))),
		own: SHADOW_OWN,
	};
}

/**
 * A shadow value as the family writes it: each layer's colour read through the
 * family's colour slot, and any `/modifier` read as the alpha of the colour
 * each layer falls back to — `shadow-md/20` is the size at 20%.
 *
 * The alpha is applied as it is to a custom utility's body (`withAlpha`), so a
 * built-in size and a preset `@utility` size take one alpha the same way: into
 * the family's alpha slot, which every colour class in the family multiplies
 * by, and into the baked colour each layer falls back to when no colour class
 * does. Tailwind emits exactly this pair.
 *
 * Null when the modifier is not an alpha (`/50x`), and null when the value
 * carries no colour for an alpha to reach: an `@shadow` entry that is a bare
 * `var(--shadow-md)` alias has nothing to tint, and a class that emits nothing
 * is the failure a person sees, where a shadow at the wrong opacity is not.
 */
function shadowValue(
	value: string,
	family: ShadowFamilySpec,
	modifier: string | null,
	theme: ResolvedTheme,
): UtilityResult | null {
	const result = family.wrap(withShadowColorSlotLayers(value, family.colorVar));
	if (modifier === null) return result;
	const alpha = alphaModifierText(modifier, theme);
	return alpha === null ? null : withAlpha(result, alpha);
}

/**
 * A shadow family's own value: its theme token where it reads one, then
 * `none`, `initial` where the family has it, or an arbitrary shadow, each
 * routed through the family's `wrap`.
 *
 * `none` and `initial` carry no colour, so neither takes an alpha:
 * `shadow-none/50` is not `none` and falls through to the arbitrary value,
 * which has no reading for it, as in Tailwind. A colour keeps consuming its own
 * modifier, which mixes that alpha into the colour rather than replacing it.
 *
 * A token's value is inlined rather than referenced as `var(--shadow-md)`,
 * because the colour slot has to sit inside the value, and a slot written into
 * a `:root` token resolves against `:root` (shadow-layer.ts). The cost is that
 * `--shadow-md` is not referenced, so token pruning does not emit it unless the
 * project's own CSS names it. Tailwind makes the same trade for the same
 * reason.
 */
function ownShadow(family: ShadowFamilySpec): UtilityResolver {
	return (ctx) => {
		if (family.tokens !== undefined) {
			const token = readScale(family.tokens(ctx.theme), ctx, ctx.base);
			if (token !== null) return shadowValue(token, family, ctx.modifier, ctx.theme);
		}
		if (ctx.value === SHADOW_NONE) return family.none();
		if (family.initial && ctx.value === SHADOW_INITIAL) return single(family.colorVar, "initial");
		const shadow = ownCSS(ctx, SHADOW_OWN);
		return shadow === null ? null : shadowValue(shadow, family, ctx.modifier, ctx.theme);
	};
}

/**
 * A shadow family's registration row on `root`: its own value, then its
 * colour, then whatever `after` lists. Its value space is the `shadow` kind,
 * which offers the colours after the tokens, and the values that come from no
 * namespace — the reset, and the colour reset where the family has one — which
 * no theme token can produce and the parser keeps whole. A family with tokens
 * takes a modifier on its bare root (`shadow/20`).
 */
export function shadowRow(
	root: string,
	family: ShadowFamilySpec,
	after: readonly RowReading[] = [],
): RootRow {
	return {
		roots: [root],
		resolvers: [ownShadow(family), colorReading(shadowColor(family)), ...after],
		kinds: ["shadow"],
		whole: family.initial ? [SHADOW_NONE, SHADOW_INITIAL] : [SHADOW_NONE],
		...(family.tokens === undefined ? {} : { bareModifier: true }),
	};
}
