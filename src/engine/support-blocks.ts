/**
 * Support blocks — the @property/@keyframes scaffolding certain CSS features
 * need to work (gradient stops, mask stops, transform axes, enter/exit
 * animations), each wanted when the CSS names a slot it registers. A family's
 * slots are the family's own (utilities/), declared beside the values that read
 * them, and each family registers its own rows (`Family.support`); this module
 * adds the animation row and puts them in order.
 *
 * One table serves both detection sites — the compile loop, per rule, and the
 * read of the user's own CSS at the end of `compile()` (engine/index.ts) — so
 * the "this CSS implies these support blocks" knowledge is not kept twice between
 * them. A matched row is held once per compile, whichever site matched it,
 * so neither can push a block twice.
 */

import { ANIMATION_SLOTS } from "../utilities/animations.js";
import { FAMILIES } from "../utilities/roots/index.js";
import { SUPPORT_ORDER, type SupportRow } from "../utilities/roots/types.js";
import type { SlotRegistration } from "../utilities/slots.js";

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
 * data in this order, preserving the output byte layout: every family's rows
 * (`Family.support`, each family's own module), in {@link SUPPORT_ORDER}, then
 * the animation row.
 */
export const SUPPORT_BLOCKS: readonly SupportBlock[] = Object.freeze([
	...FAMILIES.flatMap(({ support = [] }) => support)
		.sort((a, b) => SUPPORT_ORDER.indexOf(a.id) - SUPPORT_ORDER.indexOf(b.id))
		.map(supportBlock),
	ANIMATION_BLOCK,
]);
