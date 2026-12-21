/**
 * The `box-shadow` families — `shadow-*`, `inset-shadow-*`, `ring-*`,
 * `inset-ring-*` and `ring-offset-*` — and `text-shadow-*`, with the slots
 * every shadow family meets on, the drop shadow's colour and alpha included. A
 * shadow family is the shared template (shadow-family.ts) told where its value
 * lands; a ring is a width read beside its colour.
 */

import { MULTIPLIED_COLOR_SLOTS } from "./shadow-slots.js";
import { type ShadowFamilySpec, shadowRow } from "./shadow-family.js";
import { borderWidth } from "../borders.js";
import { BARE_VALUE } from "../build.js";
import { alphaSlotOf } from "../color-slots.js";
import type { UtilityContext } from "../context.js";
import { multi, single, type UtilityResult } from "../result.js";
import { layeredSlots, readSlot, type SlotRegistration, writeSlot } from "../slots.js";
import type { Ladder } from "../ladder.js";
import { colorOrWidthReadings, type Family, PARENT, type RowValues } from "../roots/types.js";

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

/** The layer slots `shadow-*` and `inset-shadow-*` write. */
const SHADOW_SLOT = "--ri-shadow";
const INSET_SHADOW_SLOT = "--ri-inset-shadow";

/** The `box-shadow` layer slots, in the order the composition reads them. */
const SHADOW_LAYERS: readonly SlotRegistration[] = Object.freeze(
	[
		INSET_SHADOW_SLOT,
		"--ri-inset-ring-shadow",
		"--ri-ring-offset-shadow",
		"--ri-ring-shadow",
		SHADOW_SLOT,
	].map((name) => ({ name, syntax: '"*"', initial: SHADOW_LAYER_NONE })),
);

/** `box-shadow`, one layer per composable family. */
const SHADOW_CHAIN = layeredSlots("box-shadow", SHADOW_LAYERS, readSlot);

function composedShadow(slot: string, value: string): UtilityResult {
	return writeSlot(SHADOW_CHAIN, slot, value);
}

/**
 * `shadow-*`, which reads the theme's `@shadow` before the shared template.
 * RI-1124 warns at definition time when a token takes a built-in's name.
 */
const BOX_SHADOW: ShadowFamilySpec = {
	none: () => composedShadow(SHADOW_SLOT, SHADOW_LAYER_NONE),
	colorVar: "--ri-shadow-color",
	initial: true,
	wrap: (layers) => composedShadow(SHADOW_SLOT, layers.join(", ")),
	tokens: (theme) => theme.shadows,
};

const INSET_SHADOW: ShadowFamilySpec = {
	none: () => composedShadow(INSET_SHADOW_SLOT, `inset ${SHADOW_LAYER_NONE}`),
	colorVar: "--ri-inset-shadow-color",
	initial: true,
	wrap: (layers) => composedShadow(INSET_SHADOW_SLOT, layers.join(", ")),
};

// text-shadow — independent of box-shadow; color uses its own
// --ri-text-shadow-color so it never collides with shadow-{color} in the merger.
const TEXT_SHADOW: ShadowFamilySpec = {
	none: () => single("text-shadow", "none"),
	colorVar: "--ri-text-shadow-color",
	initial: true,
	wrap: (layers) => single("text-shadow", layers.join(", ")),
};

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
 * A ring family's width, on a root it shares with the ring's colour, drawn as
 * `<flag>0 0 0 <w> var(--ri-*-ring-color, currentColor)`. It reads as a border
 * width does: bare is 1px — the families answer a name with no value at all,
 * which is why their rows list the bare root — an integer is pixels, and an
 * arbitrary value is the width only when it is one, as the root's reading says
 * (`colorOrWidthReadings`): a length is the width, and a bare `var()`, a
 * percentage, a bare number or a colour is the colour, which is where Tailwind
 * 4.3.3 splits the rings. A width takes no `/modifier`: there is no colour in
 * it to set an alpha on, and the ring's colour is a class of its own, so
 * `ring-[3px]/20` resolves to nothing, as every ring form does in Tailwind
 * 4.3.3.
 *
 * A ring's colour is plain, written to the family's colour slot: a ring width
 * carries no colour for an alpha to bake into, so the family has no alpha slot
 * for a colour to multiply by. Ring colours are unwrapped in Tailwind 4.3.3 for
 * the same reason.
 */
const ringShadow = (family: RingFamily): Ladder =>
	borderWidth((width) =>
		composedShadow(
			family.slot,
			`${family.insetPrefix}0 0 0 ${family.width(width)} var(${family.colorVar}, currentColor)`,
		),
	);

/**
 * `ring-offset-*`'s width: the offset width and the offset ring's own shadow
 * layer. Its colour writes only the colour slot.
 *
 * Neither emits `box-shadow`. The layer joins the chain that a `ring-*` (or any
 * other shadow-family class) already composes, which is exactly what keeps
 * `ri("ring-2 ring-offset-2")` from deleting the ring: a claim on `box-shadow`
 * here would dominate the ring that does the visible work. Tailwind emits the
 * same two declarations and no shorthand, for the same reason.
 */
const RING_OFFSET: Ladder = {
	property: (width) =>
		multi(
			[RING_OFFSET_WIDTH_SLOT.name, width],
			[
				"--ri-ring-offset-shadow",
				`${RING_INSET_FLAG}0 0 0 ${RING_OFFSET_WIDTH} ${readSlot(RING_OFFSET_COLOR)}`,
			],
		),
	int: "px",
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
 * The slots the shadow and ring families meet on, and what each registers as:
 *
 * - The `box-shadow` layer slots, `0 0 #0000` — the no-op layer the composition
 *   above already falls back to.
 * - The colour slots the engine multiplies, with no initial value, so an unset
 *   one stays guaranteed-invalid and each value's own `var(…, <colour>)`
 *   supplies the colour the class baked in; the drop-shadow's is among them,
 *   because its colour classes write it the same way.
 * - The alpha slot beside each of those, named by `alphaSlotOf`. `100%` makes
 *   an unset alpha the identity, which is what lets a colour class read it
 *   unconditionally.
 * - The rings' colours, the offset ring's colour and width, and the inset flag,
 *   each as the ring values above read it.
 *
 * Not the `drop-shadow` geometry layer: that slot lives in the `filter` chain,
 * and is registered with the rest of that chain.
 */
const SHADOW_FAMILY_SLOTS: readonly SlotRegistration[] = Object.freeze([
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

/** A ring's width is every number, beside its colours. */
const RING_VALUES = { kinds: ["int"] } satisfies RowValues;

/** The shadow and ring roots, and the slots they meet on. */
export const SHADOWS: Family = {
	rows: [
		shadowRow("shadow", BOX_SHADOW),
		shadowRow("inset-shadow", INSET_SHADOW),
		// A theme colour named `shadow-…` is read by the `text` row after the
		// shadow declines the value.
		shadowRow("text-shadow", TEXT_SHADOW, [PARENT]),
		// A ring's width and its colour, in the order the root's reading asks
		// them. The bare form is the ring families' own value — a 1px ring —
		// listed as the empty value part, which the enumeration reads as the root
		// itself, and a whole name the parser keeps. `ring-inset` is a keyword the
		// outer ring alone has, asked after the colour: `inset-ring` is already
		// inset, and `inset-ring-inset` is not a class in either engine. The
		// keyword is the root's to claim: a theme colour named `inset` makes the
		// class a ring colour, and only the root's reading can say which of the
		// two it is.
		{
			roots: ["ring"],
			resolvers: [
				...colorOrWidthReadings("ring", { property: RING.colorVar }, ringShadow(RING), false),
				resolveRingInset,
			],
			...RING_VALUES,
			whole: [BARE_VALUE],
			claims: ["inset"],
		},
		// `ring-offset-*` gets first refusal on its names, and reads the `ring`
		// row when it declines a value: a theme is free to name a colour
		// `offset-blue`, and then `ring-offset-blue` is a ring colour that happens
		// to start with the longer prefix. An offset has no bare form.
		{
			roots: ["ring-offset"],
			resolvers: [
				...colorOrWidthReadings(
					"ring-offset",
					{ property: RING_OFFSET_COLOR.name },
					RING_OFFSET,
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
				{ property: INSET_RING.colorVar },
				ringShadow(INSET_RING),
				false,
			),
			...RING_VALUES,
			whole: [BARE_VALUE],
		},
	],
	// The shadow and ring families' slots: geometry, colour, alpha and the ring's
	// own flags. Two classes meet on one element for any of this to render —
	// `shadow-md` writes the geometry, `shadow-red-500` the colour — and the
	// slots are read at use time, so they are registered `inherits: false` to
	// keep that meeting per element: an unregistered slot carries a parent's
	// answer down the tree, and the inline `var(--ri-shadow, 0 0 #0000)`
	// fallbacks cannot cover that, since an inherited property is set.
	// `__tests__/engine/support-blocks.test.ts` holds every family's list
	// complete.
	support: [{ id: "shadow", registrations: SHADOW_FAMILY_SLOTS }],
};
