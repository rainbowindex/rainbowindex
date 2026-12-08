/**
 * Every sample the enumeration offers of a value space no list could hold
 * whole — every spacing step, every integer, every angle. Each is offered as
 * written, and the resolver probe drops what a root does not read, so a list
 * may over-approximate.
 *
 * Two kinds of list, kept in one place so a root added has one place to look:
 *
 * - a kind's samples, offered to every root whose value space lists the kind;
 * - a root's own samples ({@link SpaceFields.samples}), which the parser splits
 *   and a custom functional root may take.
 */

import { FRACTIONAL } from "./values.js";
import type { SpaceFields, ValueSpaceKind } from "./value-space.js";

/** `1` … `n`, the counts a grid family offers by name. */
export const counts = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i + 1));

/** The kinds of an open space offered by its samples alone. */
const NO_KINDS: readonly ValueSpaceKind[] = Object.freeze([]);

/**
 * An open space a root is offered by its samples, and `besides`, the kinds it
 * is offered beyond them — none unless given. The kinds stand in place of what
 * the steps read: the step's own numbers are the samples, so no kind offers
 * them again. `rotate-*` is offered its angles and nothing else, `translate-*`
 * its samples and the spacing scale. Stated on the ladder that reads the space.
 */
export function sampled(
	samples: readonly string[],
	besides: readonly ValueSpaceKind[] = NO_KINDS,
): Required<Pick<SpaceFields, "kinds" | "samples">> {
	return { kinds: besides, samples };
}

// ---------------------------------------------------------------------------
// A kind's samples
// ---------------------------------------------------------------------------

/** Common spacing-scale steps to enumerate concretely; the space itself is
 *  infinite (`${number}`, underscores for decimals) — see templates. */
export const SPACING_SAMPLES: readonly string[] = Object.freeze([
	"0",
	"1",
	"1_5",
	"2",
	"2_5",
	"3",
	"4",
	"5",
	"6",
	"8",
	"10",
	"12",
	"16",
	"20",
	"24",
	"px",
]);

/** The fractions a `fraction` root is offered: halves through sixths. A
 *  translation offers every precomputed one ({@link TRANSLATION_SAMPLES}). */
export const FRACTION_SAMPLES: readonly string[] = Object.freeze([
	"1/2",
	"1/3",
	"2/3",
	"1/4",
	"3/4",
	"1/5",
	"2/5",
	"3/5",
	"4/5",
	"1/6",
	"5/6",
]);

export const INT_SAMPLES: readonly string[] = Object.freeze([
	"0",
	"1",
	"2",
	"3",
	"4",
	"6",
	"8",
	"10",
	"12",
]);

/** The nine standard font-weight steps — numeric candidates for the `weight` kind. */
export const WEIGHT_STEPS: readonly string[] = Object.freeze([
	"100",
	"200",
	"300",
	"400",
	"500",
	"600",
	"700",
	"800",
	"900",
]);

export const PERCENT_SAMPLES: readonly string[] = Object.freeze([
	"0",
	"5",
	"10",
	"15",
	"20",
	"25",
	"30",
	"40",
	"50",
	"60",
	"70",
	"75",
	"80",
	"90",
	"95",
	"100",
]);

/**
 * Amounts for the filter functions nothing clamps at 100%: `brightness`,
 * `contrast` and `saturate` brighten, boost and oversaturate past it, where
 * `grayscale`, `invert`, `sepia` and `opacity` clamp there and keep the
 * `percent` samples. The space is every integer either way, so this is the
 * `percent` steps plus the above-100 steps Tailwind publishes for those three.
 */
export const FILTER_AMOUNT_SAMPLES: readonly string[] = Object.freeze([
	...PERCENT_SAMPLES,
	"105",
	"110",
	"125",
	"150",
	"200",
]);

/**
 * Degrees for the `angle` kind — `hue-rotate`, `bg-linear` and the mask
 * angles: the steps Tailwind publishes, sampling a space that is every integer.
 * The `-` spelling turns each around and needs no sample of its own —
 * `acceptsNegative` decides the sign, and the enumeration lists the unsigned
 * names. A rotation offers its own ({@link ROTATION_SAMPLES}).
 */
export const ANGLE_SAMPLES: readonly string[] = Object.freeze(["0", "15", "30", "60", "90", "180"]);

/** Transition durations worth offering when the theme defines none. */
export const DURATION_SAMPLES: readonly string[] = Object.freeze([
	"75",
	"100",
	"150",
	"200",
	"300",
	"500",
	"700",
	"1000",
]);

/** Radii are spacing multiples, so they sample the spacing steps. `px` rides
 *  along and the resolver probe drops it — no radius accepts it. */
export const RADIUS_SAMPLES: readonly string[] = Object.freeze([
	...SPACING_SAMPLES,
	"none",
	"full",
]);

// ---------------------------------------------------------------------------
// A row's own samples
// ---------------------------------------------------------------------------

/** The enter/exit amounts worth offering; each space is every integer. */
export const ENTER_EXIT_SAMPLES: readonly string[] = Object.freeze(["0", "50", "75", "95"]);

/** The enter/exit rotations worth offering; the space is every integer. */
export const SPIN_SAMPLES: readonly string[] = Object.freeze(["45", "90", "180"]);

/** The `rotate` and `skew` degrees worth offering. */
export const ROTATION_SAMPLES: readonly string[] = Object.freeze([
	"0",
	"1",
	"2",
	"3",
	"6",
	"12",
	"45",
	"90",
	"180",
]);

/** The degrees worth offering on one axis (`rotate-x`, `skew-y`). */
export const AXIS_ROTATION_SAMPLES: readonly string[] = Object.freeze([
	"0",
	"3",
	"6",
	"12",
	"45",
	"90",
]);

/** The scale factors worth offering, as percentages. */
export const SCALE_SAMPLES: readonly string[] = Object.freeze([
	"0",
	"50",
	"75",
	"90",
	"95",
	"100",
	"105",
	"110",
	"125",
	"150",
]);

/** Every fraction the shared table precomputes; a translation's ladder adds `full`. */
export const TRANSLATION_SAMPLES: readonly string[] = Object.freeze(Object.keys(FRACTIONAL));

/** A mask gradient stop's positions worth offering; the space is every percentage. */
export const MASK_STOP_SAMPLES: readonly string[] = Object.freeze([
	"0%",
	"10%",
	"25%",
	"50%",
	"75%",
	"90%",
	"100%",
]);

/** The `font-stretch` percentages Tailwind publishes; the space is every one. */
export const STRETCH_SAMPLES: readonly string[] = Object.freeze([
	"50%",
	"75%",
	"90%",
	"95%",
	"100%",
	"105%",
	"110%",
	"125%",
	"150%",
	"200%",
]);

/** The line counts worth offering; the space is every integer. */
export const CLAMP_SAMPLES: readonly string[] = Object.freeze(counts(6));
