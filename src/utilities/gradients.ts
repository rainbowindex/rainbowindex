/**
 * The composable gradient stops' shared model: a stop list read from slots, the
 * slots a stop's colour and position land in, and the reading of a stop's
 * position.
 *
 * Two families compose a gradient from stops a class at a time — the
 * background's (`from-*`, `via-*`, `to-*`, utilities/backgrounds.ts) and every
 * mask layer's (`mask-*-from-*`, `mask-*-to-*`, effects/masks.ts). Each writes a
 * stop's colour to `<prefix>-<end>` and its position to
 * `<prefix>-<end>-position`, registered `<length-percentage>`, and re-emits the
 * image that reads them all, so two classes on one element meet in the slots
 * instead of replacing each other's image. The colour is the stop row's
 * `ColorReading` (roots/types.ts); this module holds the rest, once.
 *
 * Where the two families differ, they differ on purpose, and say so as an
 * argument rather than as a second copy: a mask stop's colour falls back to
 * black, a background's to transparent; a mask stop's position reads Tailwind's
 * broader mask grammar ({@link MASK_STOP_POSITION}) where a background's reads
 * an integer percentage (utilities/backgrounds.ts).
 */

import { isMaskStopPositionValue } from "../vocabulary/family-values.js";
import { type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import type { UtilityResult } from "./result.js";
import type { SlotRegistration } from "./slots.js";
import { normalizeDecimalToken, spacingMultiple } from "./values.js";

/** An end of a gradient a stop class sets. */
export type StopEnd = "from" | "via" | "to";

/** The slot a stop's position lands in: `--ri-gradient-from-position`. */
export function stopPositionSlot(prefix: string, end: StopEnd): string {
	return `${prefix}-${end}-position`;
}

/** The slot a stop's colour lands in: `--ri-gradient-from`. */
export function stopColorSlot(prefix: string, end: StopEnd): string {
	return `${prefix}-${end}`;
}

/**
 * The stop list a composed gradient reads: each end's colour slot (with the
 * colour it falls back to, where it has one) and its position slot, in order —
 * `var(--ri-gradient-from, transparent) var(--ri-gradient-from-position), …`.
 * A position is read with no fallback: its registration is what places a stop
 * no class positioned ({@link stopSlots}).
 */
export function stopList(
	prefix: string,
	ends: ReadonlyArray<readonly [end: StopEnd, fallback?: string]>,
): string {
	return ends
		.map(([end, fallback]) => {
			const color = stopColorSlot(prefix, end);
			const read = fallback === undefined ? `var(${color})` : `var(${color}, ${fallback})`;
			return `${read} var(${stopPositionSlot(prefix, end)})`;
		})
		.join(", ");
}

/**
 * The registrations of one gradient's stop positions: `<length-percentage>`,
 * each at where its stop sits until a class moves it — so a lone `from-*` or
 * `mask-*-to-*` renders with the opposite stop never set.
 */
export function stopSlots(
	prefix: string,
	initials: Readonly<Partial<Record<StopEnd, string>>>,
): SlotRegistration[] {
	return Object.entries(initials).map(([end, initial]) => ({
		name: stopPositionSlot(prefix, end as StopEnd),
		syntax: '"<length-percentage>"',
		initial,
	}));
}

/**
 * The background gradient's stops (utilities/backgrounds.ts): their slots'
 * prefix, and where each sits until a class moves it.
 */
export const BACKGROUND_STOPS = {
	prefix: "--ri-gradient",
	initials: { from: "0%", via: "50%", to: "100%" },
} as const;

/** The background gradient's stop positions, as they are registered. */
export const GRADIENT_SLOTS: readonly SlotRegistration[] = Object.freeze(
	stopSlots(BACKGROUND_STOPS.prefix, BACKGROUND_STOPS.initials),
);

/**
 * How a stop root reads its position: whether the value is one, which is the
 * vocabulary's reading so `ri()` asks the same (vocabulary/family-values.ts),
 * and the CSS a position writes — or null for a position no declaration can
 * hold, which the root writes nothing for.
 */
export type StopPosition = (ctx: UtilityContext) => string | null;

/**
 * A mask stop's position — Tailwind's mask grammar, broader than a background
 * stop's: a bare number is spacing steps, a decimal percentage is as written,
 * and an arbitrary value of either spelling is a position unless it is the
 * colour.
 */
export const MASK_STOP_POSITION: StopPosition = (ctx) => {
	const { value, parts } = ctx;
	if (!isMaskStopPositionValue(value, parts)) return null;
	const step = spacingMultiple(value);
	if (step !== null) return step;
	if (value.endsWith("%")) return `${normalizeDecimalToken(value.slice(0, -1))}%`;
	return wholeCSS(ctx);
};

/**
 * A stop root's position reading: the position its grammar reads, written by
 * `write` — the stop's position slot and whatever the family re-emits with it.
 * Its row reads the stop's colour after it, so a value that is not a position
 * is the colour's.
 */
export function stopPosition(
	read: StopPosition,
	write: (position: string) => UtilityResult,
): UtilityResolver {
	return (ctx) => {
		const at = read(ctx);
		return at === null ? null : write(at);
	};
}
