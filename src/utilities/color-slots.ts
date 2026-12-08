/**
 * Colour slots: the custom properties named `--…-color` that hold a colour, the
 * alpha slot beside each, and what a `/alpha` does to a value that reads one.
 * One convention for every slot, the engine's and an author's alike; which
 * slots the engine itself multiplies by their alpha slot is the families' to
 * say, and is handed in.
 */

import { CSS_NAME_CLASS } from "../css/names.js";
import { rewriteCalls, varArgument } from "../css/calls.js";

/** A custom property that holds a colour, by the `--…-color` convention. */
const COLOR_SLOT_RE = new RegExp(`^--${CSS_NAME_CLASS}+-color$`, "u");

/**
 * The alpha slot beside a colour slot: `--ri-shadow-color` →
 * `--ri-shadow-alpha`.
 *
 * One convention, not a table: a family that has a colour slot has an alpha slot
 * with the same stem, so nothing has to list the families twice.
 */
export function alphaSlotOf(colorSlot: string): string {
	return `${colorSlot.slice(0, -"-color".length)}-alpha`;
}

/** What a `/alpha` did to one value: the rewritten value, and the alpha slots a
 *  colour beside it will read — one per multiplied slot the value carries, and
 *  so empty for a value whose slots nothing multiplies. */
export interface SlotAlpha {
	readonly value: string;
	readonly alphaSlots: readonly string[];
}

/**
 * Apply `alpha` to every colour slot in a value: `var(--ri-shadow-color, rgb(0 0
 * 0 / 0.1))` becomes `var(--ri-shadow-color, oklab(from rgb(0 0 0 / 0.1) l a b /
 * 20%))`. `null` when the value carries no slot, so a `/alpha` on a class with
 * no colour to tint can be refused rather than silently dropped.
 *
 * The alpha *replaces* the colour's own rather than multiplying it — a baked
 * `rgb(0 0 0 / 0.1)` under `/20` is 20% black, not 2%. `color-mix()` can only
 * multiply, so this is relative colour syntax, as it is in Tailwind 4.1+.
 *
 * Where the alpha lands depends on whether the engine multiplies the slot by its
 * alpha slot, which `multiplied` answers:
 *
 * - A multiplied slot: only the slot's *fallback* is wrapped — the baked colour
 *   the class ships with — and its alpha slot is returned, so a colour class
 *   beside it, which multiplies by that slot, takes the same alpha and the two
 *   alphas multiply rather than one replacing the other. A slot with no
 *   fallback has no baked colour to tint and is left alone.
 * - Any other slot — one an author declared in an `@utility` body — takes the
 *   alpha on the whole `var()`, because nothing reads an alpha slot for it:
 *   `glow/50` over `var(--my-glow-color, red)` is whatever colour the slot
 *   holds, at 50%.
 *
 * A `var()` whose name is not a colour slot is walked into rather than skipped,
 * so a slot nested in another value's fallback is still found.
 */
export function withSlotAlpha(
	value: string,
	alpha: string,
	multiplied: ReadonlySet<string>,
): SlotAlpha | null {
	let found = false;
	const alphaSlots: string[] = [];
	const out = rewriteCalls(value, "var", (call) => {
		const { name, fallback } = varArgument(call.inner);
		if (!COLOR_SLOT_RE.test(name)) return null;
		found = true;
		const text = value.slice(call.start, call.end);
		if (!multiplied.has(name)) return `oklab(from ${text} l a b / ${alpha})`;
		const alphaSlot = alphaSlotOf(name);
		if (!alphaSlots.includes(alphaSlot)) alphaSlots.push(alphaSlot);
		return fallback === null ? text : `var(${name}, oklab(from ${fallback} l a b / ${alpha}))`;
	});
	return found ? { value: out, alphaSlots } : null;
}
