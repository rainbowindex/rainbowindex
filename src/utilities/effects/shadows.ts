/**
 * Shadow-family utilities — shadow, inset-shadow, ring, inset-ring,
 * text-shadow — plus the shared family template the drop-shadow filter
 * also composes.
 */

import {
	alphaSlotOf,
	MULTIPLIED_COLOR_SLOTS,
	type MultipliedColorSlot,
	withAlphaSlotFactor,
	withShadowSlotAlpha,
} from "./shadow-slots.js";
import { withShadowColorSlotLayers } from "./shadow-layer.js";
import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import type { OwnValueName } from "../../vocabulary/own-value.js";
import { colorOrOwnRoot } from "../../vocabulary/root-readings.js";
import { borderWidth } from "../borders.js";
import { ownCSS, type UtilityContext, type UtilityResolver } from "../context.js";
import { BARE_VALUE, multi, single, type UtilityResult } from "../result.js";
import type { ColorTarget } from "../color.js";
import { layeredSlots, readSlot, type SlotRegistration, writeSlot } from "../slots.js";
import { type Ladder, readScale } from "../ladder.js";
import { alphaModifierText } from "../modifier.js";
import { colorOrWidthReadings, colorReading, type Family, PARENT } from "../roots/types.js";
import type { RowValues, ValueSpaceKind } from "../value-space.js";

// ---------------------------------------------------------------------------
// Composable box-shadow (shadow · inset-shadow · ring · inset-ring)
//
// Every shadow/ring utility writes its own slot var AND emits one shared
// `box-shadow` composing all slots, so a ring and a shadow layer instead of
// clobbering each other (the merge survival rule keeps distinct slot vars).
//
// `box-shadow` itself is not a registerable syntax, but every slot that feeds
// it is registered (`SHADOW_FAMILY_SLOTS`, below; utilities/slots.ts says why a
// slot must not inherit): unregistered, a parent's `shadow-md` would draw itself
// on a child's `ring-2`. The inline `0 0 #0000` fallbacks carry the same no-op
// in a browser without `@property`.
// ---------------------------------------------------------------------------

/** What a layer slot no class has written contributes: a shadow that draws
 *  nothing. Both the inline fallback below and the registered initial value. */
const SHADOW_LAYER_NONE = "0 0 #0000";

/** The `box-shadow` layer slots, in the order the composition reads them. */
const SHADOW_LAYERS: readonly SlotRegistration[] = Object.freeze(
	[
		"--ri-inset-shadow",
		"--ri-inset-ring-shadow",
		"--ri-ring-offset-shadow",
		"--ri-ring-shadow",
		"--ri-shadow",
	].map((name) => ({ name, syntax: '"*"', initial: SHADOW_LAYER_NONE })),
);

/** `box-shadow`, one layer per composable family. */
const SHADOW_CHAIN = layeredSlots("box-shadow", SHADOW_LAYERS, readSlot);

function composedShadow(slot: string, value: string): UtilityResult {
	return writeSlot(SHADOW_CHAIN, slot, value);
}

/** The built-in reset, and the colour reset the families that register one take
 *  (see {@link ShadowFamily.initial}). Named rather than spelled inline, because
 *  {@link SHADOW_RESET_VALUES} is derived from them, and the reset is a whole
 *  name the parser keeps on the box-shadow families (`SHADOWS`, below). */
export const SHADOW_NONE = "none";
const SHADOW_INITIAL = "initial";

/**
 * The value parts the box and text shadow families answer from no namespace at
 * all: the built-in reset, and the colour reset. Their rows' value spaces
 * (`SHADOWS`, below) read this list, so `shadow-none` reaches the enumeration,
 * and through it the merge parity walk, from the template that answers it
 * rather than from a whole-name claim row. The drop shadow has the reset alone
 * (effects/filters.ts).
 */
const SHADOW_RESET_VALUES: readonly string[] = Object.freeze([SHADOW_NONE, SHADOW_INITIAL]);

/** Everything that distinguishes one shadow family from another. */
export interface ShadowFamily {
	/** The family's `none` reset. Not a shadow anyone can colour, so it bypasses
	 *  the colour slot — `0 0 #0000` would otherwise gain a fallback nothing can
	 *  use. A result rather than a layer, because what a reset writes is the
	 *  family's to decide: a transparent box-shadow layer, `text-shadow: none`,
	 *  or a cleared filter slot. */
	readonly none: () => UtilityResult;
	/**
	 * The slot a colour class writes, which the family's sizes read. One of the
	 * slots the engine multiplies by an alpha slot, by type, so the alpha a size
	 * class sets lands on its fallback (utilities/effects/shadow-slots.ts).
	 */
	readonly colorVar: MultipliedColorSlot;
	/**
	 * Whether `<family>-initial` is a spelling this family has.
	 *
	 * It unsets the family's colour var so the shadow value's own baked-in
	 * colour applies again — used under a variant, as in `shadow-red-500
	 * dark:shadow-initial`. Tailwind registers it for box, inset and text
	 * shadows and not for drop-shadow, which shares this resolver.
	 */
	readonly initial: boolean;
	/**
	 * Layers, not one string: `drop-shadow()` takes exactly one shadow, so a
	 * two-layer value has to become two space-separated calls rather than one
	 * call with two arguments. Each family joins them as its property needs.
	 */
	readonly wrap: (layers: readonly string[]) => UtilityResult;
}

/**
 * What a shadow family reads as its own value beside its colour: a whole
 * shadow, which has no arbitrary value type to infer, so anything that reads as
 * a colour is the colour and the rest is the shadow — `shadow-[red]` is the
 * colour, `shadow-[0_0_2px_red]` the shadow (vocabulary/own-value.ts). Read by
 * the family's own value ({@link shadowFamily}) and its row's colour alike.
 */
const SHADOW_OWN = "shadow" satisfies OwnValueName;

/**
 * Where a shadow colour class's colour lands: multiplied by the family's alpha
 * slot, which is where a size class's `/alpha` lands.
 *
 * `shadow-md/20 shadow-red-500/50` is red at 10% because of this — the two alphas
 * multiply, as they do in Tailwind, instead of the size's replacing the colour's.
 * See utilities/effects/shadow-slots.ts for the slot and engine/support-blocks.ts for its
 * registration.
 */
function shadowColor(family: ShadowFamily): ColorTarget {
	const { colorVar } = family;
	return {
		property: (color) => single(colorVar, withAlphaSlotFactor(color, alphaSlotOf(colorVar))),
		own: SHADOW_OWN,
	};
}

/**
 * The family's own value, with any `/modifier` read as the alpha of the colour
 * each layer falls back to — `shadow-md/20` is the size at 20%.
 *
 * The alpha is written twice, which is what makes it mean the same thing whether
 * or not a colour class stands beside it: into the family's alpha slot, which
 * every colour class in the family multiplies by, and into the baked colour each
 * layer falls back to when no colour class does. Tailwind emits exactly this
 * pair.
 *
 * Null when the modifier is not an alpha (`/50x`), and null when the value
 * carries no colour for an alpha to reach: an `@shadow` entry that is a bare
 * `var(--shadow-md)` alias has nothing to tint, and a class that emits nothing
 * is the failure a person sees, where a shadow at the wrong opacity is not.
 */
function shadowValue(
	value: string,
	family: ShadowFamily,
	modifier: string | null,
	theme: ResolvedTheme,
): UtilityResult | null {
	const layers = withShadowColorSlotLayers(value, family.colorVar);
	if (modifier === null) return family.wrap(layers);
	const alpha = alphaModifierText(modifier, theme);
	if (alpha === null) return null;
	const tinted = layers.map((layer) => withShadowSlotAlpha(layer, alpha));
	if (!tinted.some((layer) => layer !== null)) return null;
	const result = family.wrap(tinted.map((layer, index) => layer?.value ?? layers[index]));
	return {
		...result,
		declarations: [
			{ property: alphaSlotOf(family.colorVar), value: alpha },
			...result.declarations,
		],
	};
}

/** A shadow family's two readings: its own value, and where its colour lands. */
export interface ShadowReadings {
	/**
	 * `none`, maybe `initial`, and an arbitrary value that is the family's own,
	 * each routed through the family's `wrap`. Its row asks the colour after it
	 * (`SHADOWS`, below).
	 */
	readonly own: UtilityResolver;
	/** The row's colour: the colour multiplied by the family's alpha slot. */
	readonly color: ColorTarget;
}

/**
 * The readings of one shadow family: its own value, which accepts `none`, maybe
 * `initial`, or an arbitrary shadow, and its colour, which its row reads after
 * it (`COLOR`, roots/types.ts) with the same {@link SHADOW_OWN}, so the two
 * never both take a value.
 *
 * `none` and `initial` carry no colour, so neither takes an alpha:
 * `shadow-none/50` resolves to nothing, as it does in Tailwind. A colour keeps
 * consuming its own modifier through `resolveColor`, which mixes that alpha into
 * the colour rather than replacing it. A `/modifier` on the family's own value
 * is the alpha of the colour it falls back to: `shadow-[0_2px_4px_red]/50` is a
 * shadow with an alpha.
 */
export function shadowFamily(family: ShadowFamily): ShadowReadings {
	return {
		own: (ctx) => {
			// Neither name can carry a modifier and still be itself, so no split is
			// needed here: `shadow-none/50` is not `none` and falls through to the
			// value, which has no reading for it.
			if (ctx.value === SHADOW_NONE) return family.none();
			if (family.initial && ctx.value === SHADOW_INITIAL) {
				return single(family.colorVar, "initial");
			}
			const shadow = ownCSS(ctx, SHADOW_OWN);
			return shadow === null ? null : shadowValue(shadow, family, ctx.modifier, ctx.theme);
		},
		color: shadowColor(family),
	};
}

/** `shadow-*`. Its theme lookup is the one thing the shared template lacks. */
const BOX_SHADOW: ShadowFamily = {
	none: () => composedShadow("--ri-shadow", SHADOW_LAYER_NONE),
	colorVar: "--ri-shadow-color",
	initial: true,
	wrap: (layers) => composedShadow("--ri-shadow", layers.join(", ")),
};

const INSET_SHADOW: ShadowFamily = {
	none: () => composedShadow("--ri-inset-shadow", `inset ${SHADOW_LAYER_NONE}`),
	colorVar: "--ri-inset-shadow-color",
	initial: true,
	wrap: (layers) => composedShadow("--ri-inset-shadow", layers.join(", ")),
};

// text-shadow — independent of box-shadow; color uses its own
// --ri-text-shadow-color so it never collides with shadow-{color} in the merger.
const TEXT_SHADOW: ShadowFamily = {
	none: () => single("text-shadow", "none"),
	colorVar: "--ri-text-shadow-color",
	initial: true,
	wrap: (layers) => single("text-shadow", layers.join(", ")),
};

const BOX_SHADOW_READINGS = shadowFamily(BOX_SHADOW);

/**
 * `shadow-*`: the theme's `@shadow` first, then the shared template.
 *
 * Theme first: `@shadow { none: … }` replaces the built-in reset instead of
 * being silently dropped. RI-1124 warns at definition time. The lookup reads
 * the size without its `/alpha` — `shadow-md/20` is the `md` token at 20%, and
 * `shadow/20` the `DEFAULT` one — while everything after it takes the value
 * whole, because `shadow-red-500/20` is one colour with its own modifier.
 *
 * The token's value is INLINED rather than referenced as `var(--shadow-md)`,
 * because the colour slot has to sit inside the value and a slot written into
 * a `:root` token resolves against `:root` — see utilities/effects/shadow-layer.ts. The
 * cost is that `--shadow-md` is not referenced, so token pruning does not emit
 * it unless the project's own CSS names it. Tailwind makes exactly
 * the same trade for exactly the same reason.
 */
const SHADOW: ShadowReadings = {
	own: (ctx) => {
		const token = readScale(ctx.theme.shadows, ctx, ctx.base);
		if (token !== null) return shadowValue(token, BOX_SHADOW, ctx.modifier, ctx.theme);
		return BOX_SHADOW_READINGS.own(ctx);
	},
	color: BOX_SHADOW_READINGS.color,
};

const INSET_SHADOW_READINGS: ShadowReadings = shadowFamily(INSET_SHADOW);
const TEXT_SHADOW_READINGS: ShadowReadings = shadowFamily(TEXT_SHADOW);

// The outer ring carries two pieces of state its `inset-ring` sibling does
// not. `ring-inset` flips it inward through `--ri-ring-inset`, and
// `ring-offset-*` widens it through `--ri-ring-offset-width`. Both are read at
// use time by a rule that may have been emitted before either class was
// written, so a plain `ring-2` has to leave room for them unconditionally —
// hence the empty flag fallback (an unset var contributes nothing) and the
// `0px` width fallback. Both are registered like every other slot of this
// family, so a parent's `ring-inset` never turns a child's ring inward.
/** The flag `ring-inset` sets, with no value at all until it does. */
const RING_INSET: SlotRegistration = { name: "--ri-ring-inset", syntax: '"*"' };
/** The offset width `ring-offset-*` sets, `0px` until it does. */
const RING_OFFSET_WIDTH_SLOT: SlotRegistration = {
	name: "--ri-ring-offset-width",
	syntax: '"<length>"',
	initial: "0px",
};
/** The offset ring's colour: `#fff` until a colour class sets one. */
const RING_OFFSET_COLOR: SlotRegistration = {
	name: "--ri-ring-offset-color",
	syntax: '"*"',
	initial: "#fff",
};

// Trailing space, mirroring the literal `"inset "` the sibling family passes:
// both stand in the same slot, and an unset flag then leaves a harmless leading
// space rather than gluing itself to the first offset.
const RING_INSET_FLAG = `var(${RING_INSET.name},) `;
const RING_OFFSET_WIDTH = readSlot(RING_OFFSET_WIDTH_SLOT);

/**
 * What a ring family reads as its own value beside its colour: a width, so a
 * length is the width and everything else — a bare `var()`, a percentage, a
 * bare number, a colour — is the colour. Tailwind 4.3.3 splits the rings there.
 */
const RING_OWN: OwnValueName = colorOrOwnRoot("ring").own;

/** Everything that distinguishes `ring` from `inset-ring`: where its shadow
 *  layer lands, and the colour slot it reads. */
interface RingFamily {
	readonly slot: string;
	readonly colorVar: string;
	/** What stands where `inset` would: a literal for the always-inset family,
	 *  the toggling var for the one `ring-inset` can flip. */
	readonly insetPrefix: string;
	/** The width the ring draws for what a class wrote: `ring-offset-*` widens the outer one. */
	readonly width: (written: string) => string;
}

/** `ring-*`. `ring-inset` flips it inward and `ring-offset-*` widens it, both
 *  through vars read at use time — hence the fallbacks, not a fixed value. */
const RING: RingFamily = {
	slot: "--ri-ring-shadow",
	colorVar: "--ri-ring-color",
	insetPrefix: RING_INSET_FLAG,
	width: (written) => `calc(${written} + ${RING_OFFSET_WIDTH})`,
};

/** `inset-ring-*`: always inset, never offset, so it takes the literal prefix
 *  and the bare width — matching Tailwind v4.3.3 value-for-value. */
const INSET_RING: RingFamily = {
	slot: "--ri-inset-ring-shadow",
	colorVar: "--ri-inset-ring-color",
	insetPrefix: "inset ",
	width: (written) => written,
};

/**
 * A ring family's width, on a root it shares with the ring's colour (its row,
 * `SHADOWS` below, reads both), drawn as `<flag>0 0 0 <w>
 * var(--ri-*-ring-color, currentColor)`. It reads as a border width does: bare
 * is 1px — the families answer a name with no value at all, which is why their
 * rows list the bare root — an integer is pixels, and an arbitrary value is the
 * width only when it is one, as the row's colour says ({@link RING_OWN}). A
 * width takes no `/modifier`: there is no colour in it to set an alpha on, and
 * the ring's colour is a class of its own, so `ring-[3px]/20` resolves to
 * nothing, as every ring form does in Tailwind 4.3.3.
 */
const ringShadow = (family: RingFamily): Ladder =>
	borderWidth((width) =>
		composedShadow(
			family.slot,
			`${family.insetPrefix}0 0 0 ${family.width(width)} var(${family.colorVar}, currentColor)`,
		),
	);

/**
 * A ring family's colour: plain, written to the family's colour slot. A ring
 * width carries no colour for an alpha to bake into, so the family has no alpha
 * slot for a colour to multiply by. Ring colours are unwrapped in Tailwind 4.3.3
 * for the same reason.
 */
const ringColor = (slot: string): ColorTarget => ({ property: slot, own: RING_OWN });

/** The width and the colour of one ring root, for its row (`SHADOWS`, below). */
interface RingReadings {
	readonly width: Ladder;
	readonly color: ColorTarget;
}

/** `ring-*`: a width, then a colour, then `ring-inset` ({@link resolveRingInset}). */
const RING_READINGS: RingReadings = {
	width: ringShadow(RING),
	color: ringColor(RING.colorVar),
};

/** `inset-ring-*`: a width, or a colour. */
const INSET_RING_READINGS: RingReadings = {
	width: ringShadow(INSET_RING),
	color: ringColor(INSET_RING.colorVar),
};

/**
 * `ring-offset-*` — the width form writes the offset width and the offset
 * ring's own shadow layer; the colour form writes only the colour.
 *
 * Neither emits `box-shadow`. The layer joins the chain that a `ring-*` (or any
 * other shadow-family class) already composes, which is exactly what keeps
 * `ri("ring-2 ring-offset-2")` from deleting the ring: a claim on `box-shadow`
 * here would dominate the ring that does the visible work. Tailwind emits the
 * same two declarations and no shorthand, for the same reason.
 *
 * It gets first refusal on a `ring-offset-*` name, but only that: its row reads
 * the `ring` row after it (`SHADOWS`, below). A theme is free to name a colour
 * `offset-blue`, and then `ring-offset-blue` is a ring colour that happens to
 * start with the longer prefix — so when the offset family cannot make sense
 * of the value, the name falls through to the ring family rather than being
 * rejected. An offset has no bare form.
 */
const RING_OFFSET_READINGS: RingReadings = {
	width: {
		property: (width) =>
			multi(
				[RING_OFFSET_WIDTH_SLOT.name, width],
				[
					"--ri-ring-offset-shadow",
					`${RING_INSET_FLAG}0 0 0 ${RING_OFFSET_WIDTH} ${readSlot(RING_OFFSET_COLOR)}`,
				],
			),
		int: "px",
	},
	color: ringColor(RING_OFFSET_COLOR.name),
};

/**
 * `ring-inset` is the v3 spelling that survives into v4: it sets the flag the
 * ring shadow reads and nothing else. The `ring` row asks it after the colour,
 * so a project that declares `@color { inset: … }` still gets `ring-inset` as
 * that colour — the order the merge layer's ring reading already assumes.
 */
function resolveRingInset(ctx: UtilityContext): UtilityResult | null {
	return ctx.value === "inset" ? single(RING_INSET.name, "inset") : null;
}

/**
 * The slots the shadow and ring families meet on, and what each registers as
 * (engine/support-blocks.ts):
 *
 * - The `box-shadow` layer slots, `0 0 #0000` — the no-op layer the composition
 *   above already falls back to.
 * - The colour slots the engine multiplies, with no initial value, so an unset
 *   one stays guaranteed-invalid and each value's own `var(…, <colour>)`
 *   supplies the colour the class baked in; the drop-shadow's is among them,
 *   because its colour classes write it the same way (effects/filters.ts).
 * - The alpha slot beside each of those, named by `alphaSlotOf`. `100%` makes
 *   an unset alpha the identity, which is what lets a colour class read it
 *   unconditionally.
 * - The rings' colours, the offset ring's colour and width, and the inset flag,
 *   each as the ring values above read it.
 *
 * Not the `drop-shadow` geometry layer: that slot lives in the `filter` chain,
 * and is registered with the rest of that chain.
 */
export const SHADOW_FAMILY_SLOTS: readonly SlotRegistration[] = Object.freeze([
	...SHADOW_LAYERS,
	...[...MULTIPLIED_COLOR_SLOTS].map((name) => ({ name, syntax: '"*"' })),
	...[...MULTIPLIED_COLOR_SLOTS].map((name) => ({
		name: alphaSlotOf(name),
		syntax: '"<percentage>"',
		initial: "100%",
	})),
	{ name: RING.colorVar, syntax: '"*"' },
	{ name: INSET_RING.colorVar, syntax: '"*"' },
	RING_OFFSET_COLOR,
	RING_OFFSET_WIDTH_SLOT,
	RING_INSET,
]);

/**
 * A shadow row's value space: the `shadow` kind, which offers the colours after
 * the tokens since each row reads a colour, and the two values that come from
 * no namespace ({@link SHADOW_RESET_VALUES}). Neither is a theme token, so the
 * kind cannot produce them, and both are whole names the parser keeps.
 */
export const SHADOW_KINDS: readonly ValueSpaceKind[] = ["shadow"];
const SHADOW_VALUES = { kinds: SHADOW_KINDS, whole: SHADOW_RESET_VALUES } satisfies RowValues;

/** A ring's width is every number, beside its colours. */
const RING_VALUES = { kinds: ["int"] } satisfies RowValues;

/** The shadow and ring roots, and the slots they meet on. */
export const SHADOWS: Family = {
	rows: [
		// Each shadow family's own value — its reset, a whole shadow, the
		// `@shadow` token — then its colour, which reads the same own value beside
		// it. The bare `@shadow` DEFAULT takes an alpha: `shadow/20`.
		{
			roots: ["shadow"],
			resolvers: [SHADOW.own, colorReading(SHADOW.color)],
			...SHADOW_VALUES,
			bareModifier: true,
		},
		{
			roots: ["inset-shadow"],
			resolvers: [INSET_SHADOW_READINGS.own, colorReading(INSET_SHADOW_READINGS.color)],
			...SHADOW_VALUES,
		},
		// A theme colour named `shadow-…` is read by the `text` row after the
		// shadow declines the value.
		{
			roots: ["text-shadow"],
			resolvers: [TEXT_SHADOW_READINGS.own, colorReading(TEXT_SHADOW_READINGS.color), PARENT],
			...SHADOW_VALUES,
		},
		// A ring's width, then its colour, each reading the one own value the row's
		// colour states. The bare form is the ring families' own value — a 1px
		// ring — listed as the empty value part, which enumerate.ts reads as the
		// root itself, and a whole name the parser keeps. `ring-inset` is a keyword
		// the outer ring alone has: `inset-ring` is already inset, and
		// `inset-ring-inset` is not a class in either engine. The keyword is the
		// root's to claim: a ring reads a colour first, so a theme colour named
		// `inset` makes the class a ring colour, and only the root's reading can
		// say which of the two it is.
		{
			roots: ["ring"],
			resolvers: [
				...colorOrWidthReadings("ring", RING_READINGS.color, RING_READINGS.width, false),
				resolveRingInset,
			],
			...RING_VALUES,
			whole: [BARE_VALUE],
			claims: ["inset"],
		},
		// `ring-offset-*` falls through to the `ring` row when it declines a value,
		// so a theme colour named `offset-blue` is still a ring colour. An offset
		// has no bare form.
		{
			roots: ["ring-offset"],
			resolvers: [
				...colorOrWidthReadings(
					"ring-offset",
					RING_OFFSET_READINGS.color,
					RING_OFFSET_READINGS.width,
					false,
				),
				PARENT,
			],
			...RING_VALUES,
		},
		{
			roots: ["inset-ring"],
			resolvers: colorOrWidthReadings(
				"inset-ring",
				INSET_RING_READINGS.color,
				INSET_RING_READINGS.width,
				false,
			),
			...RING_VALUES,
			whole: [BARE_VALUE],
		},
	],
};
