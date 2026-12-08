/**
 * The engine's shadow colour slots: the four shadow families' `--…-color` slots,
 * which the engine multiplies by the alpha slot beside each, and the colour
 * every shadow colour utility writes into one. The `--…-color` convention and
 * what a `/alpha` does to a value that reads a slot are utilities/color-slots.ts'.
 */

import { mixColorAlpha } from "../../theme/color/color-mix.js";

/** The four shadow families' colour slots, in the order they are registered. */
const SHADOW_COLOR_SLOTS = [
	"--ri-shadow-color",
	"--ri-inset-shadow-color",
	"--ri-text-shadow-color",
	"--ri-drop-shadow-color",
] as const;

/** A colour slot the engine multiplies by an alpha slot: one of {@link MULTIPLIED_COLOR_SLOTS}. */
export type MultipliedColorSlot = (typeof SHADOW_COLOR_SLOTS)[number];

/**
 * The colour slots the engine itself multiplies by an alpha slot: the four
 * shadow families'. Every colour utility in those families writes its colour
 * through {@link withAlphaSlotFactor}, so a size class's `/alpha` reaches the
 * colour class beside it through the slot's alpha slot.
 *
 * The list has to be written down, because a slot's *name* cannot say it: a
 * colour slot an author declares in an `@utility` body follows the same
 * `--…-color` convention and nothing multiplies it. A `/alpha` lands on a slot
 * in this set's fallback, so the two alphas multiply, and on any other slot's
 * whole `var()`, which is the only way an alpha can reach a colour some other
 * class wrote into it.
 *
 * It is written here, apart from the shadow families, because a custom
 * `@utility` body's `/alpha` asks it too (utilities/custom-suffix.ts), and that
 * body belongs to no family. The families read it instead: a shadow family's
 * `colorVar` is typed {@link MultipliedColorSlot}, so no family can write a
 * colour slot this set leaves out, and each slot here is registered with its
 * alpha slot.
 */
export const MULTIPLIED_COLOR_SLOTS: ReadonlySet<string> = new Set(SHADOW_COLOR_SLOTS);

/**
 * A shadow colour multiplied by its family's alpha slot — the form every shadow
 * colour utility writes.
 *
 * This is where a size class's `/alpha` meets a colour class's colour. The size
 * writes `--ri-shadow-alpha: 20%`, every shadow colour reads it here, and
 * `shadow-md/20 shadow-red-500/50` is red at 10%: the two alphas multiply, as
 * they do in Tailwind, instead of the size's replacing the colour's. The slot is
 * registered `inherits: false` with `100%` as its initial value, so an unset
 * alpha is the identity and a parent's `/20` never reaches a child's colour;
 * the inline `, 100%` fallback is what carries that in a browser without
 * `@property`.
 *
 * The mix is {@link mixColorAlpha}'s, with the slot as its alpha, so a CSS-wide
 * keyword is left as it is: no alpha may wrap one.
 */
export function withAlphaSlotFactor(color: string, alphaSlot: string): string {
	return mixColorAlpha(color, `var(${alphaSlot}, 100%)`) ?? color;
}
