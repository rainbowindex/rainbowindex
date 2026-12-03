/**
 * Support blocks — the @property/@keyframes scaffolding certain CSS features
 * need to work (gradient stops, mask stops, transform axes, enter/exit
 * animations), each wanted when the CSS names a slot it registers. A family's
 * slots are the family's own (utilities/), declared beside the values that read
 * them; this module registers what they export.
 *
 * One table serves both detection sites — the compile loop, per rule, and the
 * read of the user's own CSS at the end of `compile()` (engine/index.ts) — so
 * the "this CSS implies these support blocks" knowledge is not kept twice between
 * them. A matched row is held once per compile, whichever site matched it,
 * so neither can push a block twice.
 */

import { ANIMATION_SLOTS } from "../utilities/animations.js";
import { OUTLINE_SLOTS } from "../utilities/borders.js";
import { BACKDROP, FILTER } from "../utilities/effects/filters.js";
import { MASK_SLOTS } from "../utilities/effects/masks.js";
import { SHADOW_FAMILY_SLOTS } from "../utilities/effects/shadows.js";
import { GRADIENT_SLOTS } from "../utilities/gradients.js";
import { TRANSFORM, TRANSFORM_AXIS_SLOTS } from "../utilities/effects/transforms.js";
import type { SlotRegistration } from "../utilities/slots.js";
import { FONT_VARIANT_NUMERIC } from "../utilities/typography.js";

/** Pre-computed @keyframes blocks for the enter/exit animation system. */
const ANIMATION_KEYFRAMES: readonly string[] = Object.freeze([
	`@keyframes enter {
  from {
    opacity: var(--ri-enter-opacity, 1);
    transform: translate(var(--ri-enter-translate-x, 0), var(--ri-enter-translate-y, 0)) scale(var(--ri-enter-scale, 1)) rotate(var(--ri-enter-rotate, 0));
    filter: blur(var(--ri-enter-blur, 0));
  }
}`,
	`@keyframes exit {
  to {
    opacity: var(--ri-exit-opacity, 1);
    transform: translate(var(--ri-exit-translate-x, 0), var(--ri-exit-translate-y, 0)) scale(var(--ri-exit-scale, 1)) rotate(var(--ri-exit-rotate, 0));
    filter: blur(var(--ri-exit-blur, 0));
  }
}`,
]);

/**
 * The shadow and ring families' slots (`SHADOW_FAMILY_SLOTS`,
 * utilities/effects/shadows.ts): geometry, colour, alpha and the ring's own
 * flags.
 *
 * Two classes have to meet on one element for any of this to render —
 * `shadow-md` writes the geometry, `shadow-red-500` the colour, `shadow-md/20`
 * the alpha, `ring-offset-2` the offset width — and those slots are read at use
 * time, inside a `box-shadow`, `text-shadow` or `filter` value either class may
 * have emitted.
 *
 * Registering them `inherits: false` keeps that meeting per element. Custom
 * properties inherit, so an unregistered slot carries a parent's answer down the
 * tree: a parent's `shadow-red-500` would tint a child's `shadow-md`, and a
 * parent's `ring-inset` turn a child's ring inward. The inline
 * `var(--ri-shadow, 0 0 #0000)` fallbacks cannot cover that, because a fallback
 * answers a property that is unset and an inherited property is set. They carry
 * the same defaults in a browser without `@property`.
 *
 * `__tests__/engine/support-blocks.test.ts` holds the list complete: it compiles
 * the whole enumerated class surface and fails on any `--ri-*` the output writes
 * that no block registers, outside a reviewed list.
 */
const SHADOW_FAMILY_BLOCK = supportBlock({ registrations: SHADOW_FAMILY_SLOTS });

/** One row of support scaffolding, every row the same shape. */
export interface SupportBlock {
	/**
	 * Whether CSS wants the block: the compile loop's question, asked of what a
	 * rule's text can read (`RuleText.tokenReading`), selectors left out. The
	 * user's own CSS, read at the end of `compile()`, is asked the same question
	 * unless the row {@link ignoresUserCSS}.
	 */
	wantedByRule(reading: string): boolean;
	/**
	 * The user's own CSS never wants the row, whatever it names. Set on the
	 * animation row alone, whose blocks only a class brings: user CSS naming the
	 * --ri-enter-/--ri-exit- variables has never triggered keyframe emission, and
	 * the row says so rather than leaving it to an omission at the caller.
	 */
	readonly ignoresUserCSS: boolean;
	/** The custom properties the row registers, each one `@property` rule. */
	readonly registrations: readonly SlotRegistration[];
	/** The `@keyframes` the row emits. Empty but on the animation row. */
	readonly keyframes: readonly string[];
}

/** A row as it is written: the slots it registers, and when it is wanted. */
interface SupportRow {
	readonly registrations: readonly SlotRegistration[];
	/** When the row is wanted. Absent: whenever the CSS names a slot it registers. */
	readonly test?: (css: string) => boolean;
}

/** A row that registers slots and nothing else, wanted by a class's CSS and the user's alike. */
function supportBlock({ registrations, test }: SupportRow): SupportBlock {
	return {
		wantedByRule: test ?? ((css: string) => registrations.some((slot) => css.includes(slot.name))),
		ignoresUserCSS: false,
		registrations,
		keyframes: [],
	};
}

/**
 * An `animation` declaration that names the row's keyframes, as `animate-in` and
 * `animate-out` do without writing an --ri-enter-/--ri-exit- slot.
 */
const NAMES_ANIMATION_KEYFRAMES_RE = /^animation: (?:enter|exit)(?: |$)/m;

/** The enter/exit animation row: the keyframes, and the slots they read. */
const ANIMATION_BLOCK: SupportBlock = {
	wantedByRule: (reading) =>
		reading.includes("--ri-enter-") ||
		reading.includes("--ri-exit-") ||
		NAMES_ANIMATION_KEYFRAMES_RE.test(reading),
	ignoresUserCSS: true,
	registrations: ANIMATION_SLOTS,
	keyframes: ANIMATION_KEYFRAMES,
};

/**
 * Rows in emission order — matched blocks push their @property/@keyframes
 * data in this order, preserving the output byte layout. A row is wanted when
 * the CSS names a slot it registers; the rows that test wider say why.
 */
export const SUPPORT_BLOCKS: readonly SupportBlock[] = Object.freeze([
	supportBlock({
		// A gradient image built directly wants its stop positions too.
		registrations: GRADIENT_SLOTS,
		test: (css) =>
			css.includes("--ri-gradient-") ||
			css.includes("linear-gradient(") ||
			css.includes("radial-gradient(") ||
			css.includes("conic-gradient("),
	}),
	supportBlock({
		// Any mask slot, the unregistered shape, size and colour stops included:
		// they are read by the same `mask-image` the registered layers compose.
		registrations: MASK_SLOTS,
		test: (css) => css.includes("--ri-mask-"),
	}),
	SHADOW_FAMILY_BLOCK,
	// The slots the composable `filter` and `backdrop-filter` chains meet on,
	// `drop-shadow`'s geometry layer among them.
	//
	// The same argument as the shadow families above, on a different property.
	// Every filter utility writes one slot and re-emits the whole chain —
	// `filter: var(--ri-blur,) … var(--ri-drop-shadow,)` — which lets `blur-sm
	// grayscale` compose, and makes each member of the chain a slot read on an
	// element another class may have written it on. Left unregistered, a
	// parent's `drop-shadow-md` would paint on a child whose only filter class is
	// `blur-sm`.
	//
	// `syntax: "*"` with no initial value, which is what Tailwind registers for
	// every `--tw-*` member of both chains: the slot stays guaranteed-invalid
	// until a class writes it, so each `var(--ri-…,)` in the chain contributes
	// nothing, and a reset spelled `--ri-blur: initial` (`blur-none`,
	// `drop-shadow-none`) keeps meaning "contribute nothing" rather than
	// "contribute the initial value".
	//
	// Read off the chains' own slots, so a slot added to a chain in
	// utilities/effects/filters.ts is registered by that edit alone. Two rows
	// rather than one, because they are two features: an element with
	// `backdrop-blur` composes `backdrop-filter` and reads nothing of the
	// `filter` chain, so a project that uses one pays for one.
	supportBlock({ registrations: FILTER.slots }),
	supportBlock({ registrations: BACKDROP.slots }),
	supportBlock({ registrations: OUTLINE_SLOTS }),
	supportBlock({
		// Any translate or scale slot. The prefixes exclude `--ri-enter-translate-`
		// and `--ri-exit-translate-`, which belong to the animation block below.
		registrations: TRANSFORM_AXIS_SLOTS,
		test: (css) => css.includes("--ri-translate-") || css.includes("--ri-scale-"),
	}),
	// The `transform` chain and `font-variant-numeric`, the same shape as the
	// filter chains: left unregistered, a parent's `rotate-x-12` rotates a child
	// whose only transform class is `skew-x-6`.
	supportBlock({ registrations: TRANSFORM.slots }),
	supportBlock({ registrations: FONT_VARIANT_NUMERIC.slots }),
	ANIMATION_BLOCK,
]);
