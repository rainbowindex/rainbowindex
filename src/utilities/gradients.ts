/**
 * The composable gradients' shared model: a stop list read from slots, the
 * slots a stop's position lands in, the readings of a stop's position, and a
 * gradient's direction.
 *
 * Two families compose a gradient from stops a class at a time — the
 * background's (`from-*`, `via-*`, `to-*`, utilities/backgrounds.ts) and every
 * mask layer's (`mask-*-from-*`, `mask-*-to-*`, effects/masks.ts). Each writes a
 * stop's colour to `<prefix>-<end>` and its position to
 * `<prefix>-<end>-position`, registered `<length-percentage>`, and re-emits the
 * image that reads them all, so two classes on one element meet in the slots
 * instead of replacing each other's image. The colour is the stop row's `COLOR`
 * reading (roots/types.ts); this module holds the rest, once.
 *
 * Where the two families differ, they differ on purpose, and say so here as an
 * argument rather than as a second copy: a mask stop's colour falls back to
 * black, a background's to transparent; a mask stop's position reads Tailwind's
 * broader mask grammar ({@link MASK_STOP_POSITION}) where a background's reads
 * an integer percentage ({@link GRADIENT_STOP_POSITION}).
 */

import { trimCSSWhitespace } from "../chars.js";
import { readAngleDegrees } from "../css/numbers.js";
import { isGradientPositionValue, isMaskStopPositionValue } from "../vocabulary/family-values.js";
import { readBracketAfterSlash } from "../vocabulary/rule-text.js";
import { INTEGER_RE } from "../vocabulary/value-types.js";
import { type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import { multi, single, type UtilityResult } from "./result.js";
import type { SlotRegistration } from "./slots.js";
import { normalizeDecimalToken, type StepReading, signed, spacingMultiple } from "./values.js";

// ---------------------------------------------------------------------------
// Stops
// ---------------------------------------------------------------------------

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
 * The position slots of one gradient's stops, as engine/support-blocks.ts
 * registers them: `<length-percentage>`, each at where its stop sits until a
 * class moves it — so a lone `from-*` or `mask-*-to-*` renders with the
 * opposite stop never set.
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
 * The background gradient's stops: where each sits until a class moves it.
 * {@link GRADIENT_SLOTS} registers them.
 */
export const BACKGROUND_STOPS = {
	prefix: "--ri-gradient",
	initials: { from: "0%", via: "50%", to: "100%" },
} as const;

/**
 * The background gradient's stop positions, for their registration
 * (engine/support-blocks.ts). The stops are the background family's
 * (utilities/backgrounds.ts), built on the model the mask stops share.
 */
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
 * A background stop's position: an integer percentage up to 100, as written
 * (`from-10%`), or an arbitrary value of a position's type. Anything else is the
 * colour, a custom property unhinted among them.
 */
export const GRADIENT_STOP_POSITION: StopPosition = (ctx) => {
	const { value, parts } = ctx;
	if (!isGradientPositionValue(value, parts)) return null;
	if (value.endsWith("%")) return `${Number(value.slice(0, -1))}%`;
	return wholeCSS(ctx);
};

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
 * Its row reads the stop's colour after it (`COLOR`), so a value that is not a
 * position is the colour's.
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

// ---------------------------------------------------------------------------
// Directions
// ---------------------------------------------------------------------------

/** The color interpolation method a gradient's `/modifier` names. */
const INTERPOLATION_METHODS: Readonly<Record<string, string>> = Object.freeze({
	oklab: " in oklab",
	oklch: " in oklch",
	srgb: " in srgb",
	hsl: " in hsl",
	longer: " in oklch longer hue",
	shorter: " in oklch shorter hue",
	increasing: " in oklch increasing hue",
	decreasing: " in oklch decreasing hue",
});

/**
 * The interpolation a gradient's `/modifier` names, with a leading space; ""
 * for no modifier, or one that names no method (`/zzz` is ignored). Null
 * refuses the class: a bracket that does not read as written —
 * `/[in_(]`, `/[50%;color:red]` — is not emitted without the part it lost, the
 * way an alpha is not (utilities/modifier.ts).
 */
export function resolveInterpolation(modifier: string | null): string | null {
	if (modifier === null) return "";
	if (Object.hasOwn(INTERPOLATION_METHODS, modifier)) return INTERPOLATION_METHODS[modifier];
	if (!modifier.startsWith("[")) return "";
	const arbitrary = readBracketAfterSlash(modifier);
	return arbitrary === null ? null : ` ${arbitrary}`;
}

/** The gradient's position slot and the image that reads it. */
export function gradient(position: string, image: string): UtilityResult {
	return multi(["--ri-gradient-position", position], ["background-image", image]);
}

/** What distinguishes one gradient direction root from another. */
export interface GradientDirection {
	/** The image the root draws, reading the stop list. */
	readonly image: string;
	/**
	 * What an integer angle is written after (`45` is `45deg`): `""` for a
	 * linear gradient, `from ` for a conic one, absent for a root with no angle
	 * (a radial gradient).
	 */
	readonly angle?: "" | "from ";
	/**
	 * Whether a literal bracket angle negates under a `-`, as an integer does:
	 * `-bg-linear-[45deg]` is `calc(45deg * -1)`. Every other arbitrary
	 * position — a direction, a custom property of unknown type, a whole conic
	 * position — has no negative, as in Tailwind.
	 */
	readonly signedBracket?: true;
	/**
	 * Whether the bare root draws the image (`bg-conic`, `bg-conic/oklab`): a
	 * conic and a radial gradient have a bare form, a linear one has none.
	 */
	readonly bare?: true;
}

/**
 * A gradient direction root: its `/interpolation`, then the bare form, an
 * integer angle, or an arbitrary position, each signed the one way the row
 * says ({@link signed}) — an angle multiplied, the rest refused under a `-`.
 */
export function gradientDirection({
	image,
	angle,
	signedBracket,
	bare,
}: GradientDirection): UtilityResolver {
	return (ctx) => {
		const interpolation = resolveInterpolation(ctx.modifier);
		if (interpolation === null) return null;
		if (bare && ctx.bare) {
			if (ctx.negative) return null;
			return interpolation
				? gradient(trimCSSWhitespace(interpolation), image)
				: single("background-image", image);
		}
		const position = directionPosition(ctx, angle, signedBracket === true);
		if (position === null) return null;
		const css = signed(position.reading, ctx.negative);
		return css === null ? null : gradient(`${position.after}${css}${interpolation}`, image);
	};
}

/**
 * A direction root's position, unsigned, and what it is written after: an
 * integer angle after the root's angle prefix (`from 45deg`), or a bracket as
 * written.
 */
function directionPosition(
	{ base, css }: UtilityContext,
	angle: GradientDirection["angle"],
	signedBracket: boolean,
): { readonly reading: StepReading; readonly after: string } | null {
	if (angle !== undefined && INTEGER_RE.test(base)) {
		return { reading: { css: `${base}deg`, form: "calc" }, after: angle };
	}
	if (css === null) return null;
	const form = signedBracket && readAngleDegrees(css) !== null ? "calc" : "refuse";
	return { reading: { css, form }, after: "" };
}
