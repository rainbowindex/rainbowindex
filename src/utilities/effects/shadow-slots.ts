/**
 * The engine's shadow colour slots, and what a `/alpha` does to them: the policy
 * over the shadow grammar (utilities/effects/shadow-layer.ts), which knows no slot by name.
 */

import { mixColorAlpha } from "../../css/alpha.js";
import { CSS_NAME_CLASS } from "../../css/names.js";
import { rewriteCalls, varArgument } from "../../css/calls.js";

/** A custom property that holds a colour. The engine's slots are ones
 *  (`--ri-shadow-color`, `--ri-text-shadow-color`, …) and so is one an author
 *  writes into an `@utility` body by the same convention. */
const COLOR_SLOT_RE = new RegExp(`^--${CSS_NAME_CLASS}+-color$`, "u");

/**
 * The alpha slot beside a colour slot: `--ri-shadow-color` →
 * `--ri-shadow-alpha`.
 *
 * One convention, not a table: a family that has a colour slot has an alpha slot
 * with the same stem, so nothing has to list the shadow families twice.
 */
export function alphaSlotOf(colorSlot: string): string {
	return `${colorSlot.slice(0, -"-color".length)}-alpha`;
}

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
 * colour class beside it through {@link alphaSlotOf}'s slot.
 *
 * The list has to be written down, because a slot's *name* cannot say it: a
 * colour slot an author declares in an `@utility` body follows the same
 * `--…-color` convention and nothing multiplies it. That difference is the whole
 * of what {@link withShadowSlotAlpha} branches on — a slot in this set takes the
 * alpha on its fallback, so the two alphas multiply, and a slot outside it takes
 * the alpha on the whole `var()`, which is the only way an alpha can reach a
 * colour some other class wrote into it.
 *
 * It is written in the cascade, below the utility layer, because a custom
 * `@utility` body's `/alpha` (cascade/custom-body.ts) asks it too, and the cascade
 * runs no utility code. The families read it instead: a shadow family's `colorVar`
 * (utilities/effects/shadows.ts) is typed {@link MultipliedColorSlot}, so no
 * family can write a colour slot this set leaves out, and
 * engine/support-blocks.ts registers each slot here with its alpha slot.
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
 * registered `inherits: false` with `100%` as its initial value
 * (engine/support-blocks.ts), so an unset alpha is the identity and a parent's
 * `/20` never reaches a child's colour; the inline `, 100%` fallback is what
 * carries that in a browser without `@property`.
 *
 * The mix is {@link mixColorAlpha}'s, with the slot as its alpha, so a CSS-wide
 * keyword is left as it is: no alpha may wrap one.
 */
export function withAlphaSlotFactor(color: string, alphaSlot: string): string {
	return mixColorAlpha(color, `var(${alphaSlot}, 100%)`) ?? color;
}

/** What a `/alpha` did to one value: the rewritten value, and the alpha slots a
 *  colour beside it will read — one per {@link MULTIPLIED_COLOR_SLOTS} slot the
 *  value carries, and so empty for a value whose slots are an author's own. */
export interface ShadowSlotAlpha {
	readonly value: string;
	readonly alphaSlots: readonly string[];
}

/**
 * Apply `alpha` to every colour slot in a value: `var(--ri-shadow-color, rgb(0 0
 * 0 / 0.1))` becomes `var(--ri-shadow-color, oklab(from rgb(0 0 0 / 0.1) l a b /
 * 20%))`. `null` when the value carries no slot, so a `/alpha` on a class with
 * no colour to tint can be refused rather than silently dropped.
 *
 * What a `/alpha` means on a shadow is "the shadow at this opacity", which
 * *replaces* the colour's own alpha rather than multiplying it — a size's baked
 * `rgb(0 0 0 / 0.1)` under `/20` is 20% black, not 2%. `color-mix()` can only
 * multiply, so this is relative colour syntax, as it is in Tailwind 4.1+.
 *
 * Where the alpha lands depends on whether anything multiplies the slot, which
 * is what {@link MULTIPLIED_COLOR_SLOTS} answers:
 *
 * - One of the four shadow families' slots: only the slot's *fallback* is
 *   wrapped — the baked colour the size ships with. A colour class beside it
 *   takes its alpha the other way, through {@link withAlphaSlotFactor}, so the
 *   two alphas multiply rather than the size's winning outright, as they do in
 *   Tailwind for `shadow-md/20 shadow-red-500/50`. Wrapping the whole `var()`
 *   here would make the size replace whatever arrived through the slot. A slot
 *   with no fallback has no baked colour to tint and is left alone; the alpha
 *   still reaches a colour beside it through the returned slot name.
 * - Any other slot — one an author declared in an `@utility` body — takes the
 *   alpha on the whole `var()`, because nothing here reads an alpha slot for it.
 *   `@utility glow { box-shadow: 0 0 8px var(--my-glow-color, red) }` under
 *   `glow/50` is the colour the slot resolves to at 50%, `glow-green` beside it
 *   included. Tinting only the fallback would lose the alpha for every value
 *   but the baked one, and declaring `--my-glow-alpha` beside it would be a
 *   declaration nothing reads.
 *
 * A `var()` whose name is not a colour slot is walked into rather than skipped
 * ({@link rewriteCalls}), so a slot nested in another value's fallback is still
 * found.
 */
export function withShadowSlotAlpha(value: string, alpha: string): ShadowSlotAlpha | null {
	let found = false;
	const alphaSlots: string[] = [];
	const out = rewriteCalls(value, "var", (call) => {
		const { name, fallback } = varArgument(call.inner);
		if (!COLOR_SLOT_RE.test(name)) return null;
		found = true;
		const text = value.slice(call.start, call.end);
		if (!MULTIPLIED_COLOR_SLOTS.has(name)) return `oklab(from ${text} l a b / ${alpha})`;
		const alphaSlot = alphaSlotOf(name);
		if (!alphaSlots.includes(alphaSlot)) alphaSlots.push(alphaSlot);
		return fallback === null ? text : `var(${name}, oklab(from ${fallback} l a b / ${alpha}))`;
	});
	return found ? { value: out, alphaSlots } : null;
}
