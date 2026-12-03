/**
 * The generative ramp — two numbers (chroma + hue) to a palette at any stop
 * 1–999, and each stop's dark-mode counterpart.
 *
 * The ramp is sampled from a fixed reference profile (`L_PROFILE` / `C_REF` /
 * `H_DRIFT`, captured from the reference palette): lightness is a curved,
 * compressed scale (low suffix → light, high → dark), chroma is an asymmetric
 * bell peaking at stop 500, and hue is near-flat. Dark mode is a simple ramp
 * reversal — the dark value is the stop the ramp reaches at the mirror position
 * (`1000 - suffix`), so stop 500 pivots to itself.
 */

import { weakMemo } from "../memo.js";
import { type ColorDefinition, type GenerativeColor, isPole } from "./colors.js";
import type { DarkModeConfig } from "./dark-mode.js";
import { formatOklch, gamutSafeChroma } from "./color-space.js";

/** One stop of a ramp, in OKLCH. */
export interface ColorStop {
	l: number;
	c: number;
	h: number;
}

// ---------------------------------------------------------------------------
// Reference ramp profiles
// ---------------------------------------------------------------------------

/**
 * The reference palette is defined at the 19 canonical stops 50…950 (uniform
 * step 50). Arbitrary suffixes 1–999 are sampled by interpolating these three
 * profiles, so any stop a project references stays on the same curves.
 */
const STOP_LO = 50;
const STOP_STEP = 50;

/**
 * Lightness ramp — absolute OKLCH L per stop, hue/chroma-independent, spaced for
 * EVEN PERCEIVED (APCA) CONTRAST rather than even lightness: the steps are small near
 * white and grow toward black, matching the eye's reduced sensitivity to contrast in
 * dark regions. This is what makes the dark-mode luminance mirror read
 * with the SAME perceived contrast as light mode at every stop. Stops 50–500 still
 * match the reference to <0.005; the dark half descends to near-black (~0.045 at 950)
 * so the ramp spans both poles.
 */
const L_PROFILE: readonly number[] = [
	0.9668, // 50
	0.936756, // 100
	0.905984, // 150
	0.87442, // 200
	0.841988, // 250
	0.808602, // 300
	0.774158, // 350
	0.73853, // 400
	0.701568, // 450
	0.663082, // 500
	0.622832, // 550
	0.580504, // 600
	0.535677, // 650
	0.487755, // 700
	0.435847, // 750
	0.378506, // 800
	0.313034, // 850
	0.232988, // 900
	0.045, // 950
];

/**
 * The reference stops the profiles are sampled at: 50, 100, …, 950 — the
 * canonical stops every generative color defines, and the one list every
 * reader of them walks: the contrast check's advice, the editor's swatches and
 * completions, and `--theme()`'s suggestions.
 */
export const REFERENCE_STOPS: readonly number[] = Object.freeze(
	L_PROFILE.map((_, i) => STOP_LO + i * STOP_STEP),
);

/**
 * Reference chroma — the example's chroma at each stop for the reference input
 * `REF_CHROMA`. Used as a shape: the requested chroma is scaled by
 * `C_REF[stop] / REF_CHROMA`, an asymmetric bell peaking at stop 500 where it
 * slightly *exceeds* the requested chroma (≈1.16×) and tapering to the light
 * (~0.14×) and dark (~0.27×) ends. Stored raw (not pre-divided) so every literal
 * round-trips exactly.
 */
const REF_CHROMA = 0.05;
const C_REF: readonly number[] = [
	0.006863863034589374, // 50
	0.01319862716849036, // 100
	0.019388384668336325, // 150
	0.025429811853816625, // 200
	0.03131716290796655, // 250
	0.03704281264548738, // 300
	0.04259815284255128, // 350
	0.04797259847240491, // 400
	0.053139652622711774, // 450
	0.05807254410984486, // 500
	0.057890440330825195, // 550
	0.05222950205066024, // 600
	0.04663166172903349, // 650
	0.04108661482545571, // 700
	0.035584106512529856, // 750
	0.030108630901677546, // 800
	0.02463007273923548, // 850
	0.01911062262055484, // 900
	0.013470720217073236, // 950
];

/**
 * Hue drift — degrees to add to the requested hue per stop, captured from the
 * reference (its hue minus the nominal 92°). Near-flat (sub-degree). This
 * deliberately carries the reference tool's ~0.6° offset from nominal so the
 * output matches it; base-anchor it (subtract the stop-500 entry) if the typed
 * hue should land exactly at stop 500 instead.
 */
const H_DRIFT: readonly number[] = [
	-0.93815866691077, // 50
	-0.88308454198904, // 100
	-0.82986570023714, // 150
	-0.77925524218887, // 200
	-0.73231968077941, // 250
	-0.69055370894147, // 300
	-0.65608113228225, // 350
	-0.6319804472577, // 400
	-0.62282301825498, // 450
	-0.63542113918918, // 500
	-0.65047025648765, // 550
	-0.64293938410323, // 600
	-0.63626978185344, // 650
	-0.63057786221076, // 700
	-0.62611168444876, // 750
	-0.62332854799372, // 800
	-0.62317507759171, // 850
	-0.62789446720379, // 900
	-0.64378251527182, // 950
];

/**
 * Cubic-Hermite sample of a fixed 19-point profile on the uniform stop grid
 * [50…950]. `monotone` applies the Fritsch–Carlson tangent limiter — used for
 * the lightness ramp so it never overshoots or reverses; the chroma and hue
 * profiles use plain Catmull–Rom tangents for a smooth fit. Outside the grid the
 * end segment's slope is extended linearly, so suffixes 1–999 stay continuous.
 *
 * At an exact canonical stop the result is the stored value (no interpolation),
 * so the reference palette is reproduced exactly there.
 */
function sampleProfile(values: readonly number[], suffix: number, monotone: boolean): number {
	const last = values.length - 1;
	const fx = (suffix - STOP_LO) / STOP_STEP; // fractional knot index

	if (fx <= 0) return values[0] + (values[1] - values[0]) * fx;
	if (fx >= last) return values[last] + (values[last] - values[last - 1]) * (fx - last);

	const i = Math.floor(fx);
	const t = fx - i;
	if (t === 0) return values[i];

	// Secant of the active segment and centered (Catmull–Rom) tangents at its ends.
	const seg = values[i + 1] - values[i];
	const tangent = (k: number): number => {
		if (k <= 0) return values[1] - values[0];
		if (k >= last) return values[last] - values[last - 1];
		return (values[k + 1] - values[k - 1]) / 2;
	};
	let m0 = tangent(i);
	let m1 = tangent(i + 1);

	if (monotone) {
		if (seg === 0) {
			m0 = 0;
			m1 = 0;
		} else {
			const a = m0 / seg;
			const b = m1 / seg;
			const s = a * a + b * b;
			if (s > 9) {
				const tau = 3 / Math.sqrt(s);
				m0 = tau * a * seg;
				m1 = tau * b * seg;
			}
		}
	}

	const t2 = t * t;
	const t3 = t2 * t;
	return (
		(2 * t3 - 3 * t2 + 1) * values[i] +
		(t3 - 2 * t2 + t) * m0 +
		(-2 * t3 + 3 * t2) * values[i + 1] +
		(t3 - t2) * m1
	);
}

/**
 * OKLCH lightness for a numeric suffix, sampled from the reference lightness
 * ramp. Low suffix → light, high suffix → dark, spanning near-white (~0.97) to
 * near-black (~0.045) with even-perceived-contrast spacing. Exact at the canonical
 * stops 50…950, monotone and continuous (clamped to a visible band) for any 1…999.
 */
function lightnessFromSuffix(suffix: number): number {
	// Clamp to a visible near-pole band so the extreme tokens stay distinct from the
	// page (pure white / black) in both light and dark modes.
	return Math.min(0.98, Math.max(0.02, sampleProfile(L_PROFILE, suffix, true)));
}

// ---------------------------------------------------------------------------
// Palette Generation
// ---------------------------------------------------------------------------

/** A definition's stops by suffix: one compile resolves the same (def, suffix)
 *  pairs from the token layer, dark overrides, and contrast checks. The
 *  pipeline is pure and nothing changes a definition once its directive is read,
 *  so cross-compile reuse is safe. A suffix is a stop of 0–1000, so a
 *  definition's map stays that small. */
const stopsOf = weakMemo((_def: GenerativeColor) => new Map<number, ColorStop>());

/**
 * Generate a single color stop from a generative definition and a suffix.
 * Samples the reference profiles (lightness ramp, chroma bell, hue drift) and
 * gamut-clamps the chroma.
 */
function generateStop(def: GenerativeColor, suffix: number): ColorStop {
	const stops = stopsOf(def);
	let stop = stops.get(suffix);
	if (stop === undefined) {
		stop = computeStop(def, suffix);
		stops.set(suffix, stop);
	}
	return stop;
}

function computeStop(def: GenerativeColor, suffix: number): ColorStop {
	const roundedL = Math.round(lightnessFromSuffix(suffix) * 1000) / 1000;

	// Hue: the requested hue plus the reference's sub-degree drift profile.
	// Achromatic colors keep hue 0 — hue is meaningless at zero chroma, and the
	// neutral `theme` ramp must stay a pure gray.
	const h = def.chroma > 0 ? def.hue + sampleProfile(H_DRIFT, suffix, false) : def.hue;
	const roundedH = Math.round(h * 1000) / 1000;

	// Chroma: the requested chroma scaled by the reference bell (peak ~1.16× at
	// stop 500), or flat across the ramp when `parabolic` is off. gamutSafeChroma
	// keeps it inside sRGB; floor to 4dp (never rounds up, so it can't land back out
	// of gamut) — 4 decimals keeps near-neutral palettes faithful where 3 would
	// quantize a low chroma to ~1 significant figure.
	const shapedChroma = def.parabolic
		? (def.chroma * sampleProfile(C_REF, suffix, false)) / REF_CHROMA
		: def.chroma;
	const safeC = gamutSafeChroma(roundedL, shapedChroma, roundedH);
	const roundedC = Math.floor(safeC * 10000) / 10000;

	return { l: roundedL, c: roundedC, h: roundedH };
}

/**
 * Dark-mode counterpart of a generative stop — same tone, mirrored luminance:
 * keep the light stop's chroma + hue and take the lightness of the mirror
 * stop (1000 - suffix). The two modes share ONE luminance ramp —
 * reverse-aligning the tokens, a dark stop has the exact lightness of its
 * light counterpart, so neither mode reads lighter than the other (and stop
 * 500 pivots to itself). gamutSafeChroma re-clamps the (rare) saturated stop
 * whose chroma will not fit at the mirror L. The color's own `dark` override
 * adds its chroma and hue deltas under the `shift` strategy. The global
 * `chroma-boost` tints only a ramp that has a chroma to boost, as the hue drift
 * does, so an achromatic ramp stays grey.
 */
function computeDarkStop(
	def: GenerativeColor,
	suffix: number,
	darkConfig: DarkModeConfig,
): ColorStop {
	const lightStop = generateStop(def, suffix);
	const darkL = generateStop(def, 1000 - suffix).l;

	let extraChroma = 0;
	let extraHue = 0;
	if (def.dark?.strategy === "shift") {
		extraChroma = def.dark.chromaDelta;
		extraHue = def.dark.hueDelta;
	}
	const darkH = lightStop.h + darkConfig.hueShift + extraHue;
	const boost = def.chroma > 0 ? darkConfig.chromaBoost : 0;
	const requestedChroma = lightStop.c + boost + extraChroma;

	const darkC = Math.floor(gamutSafeChroma(darkL, requestedChroma, darkH) * 10000) / 10000;
	return { l: darkL, c: darkC, h: darkH };
}

/** What a color writes into the stylesheet: its light value, and its dark value where it has one of its own. */
export interface ColorSides {
	readonly light: string;
	readonly dark: string | null;
}

/** A ramp stop in each appearance, as numbers. */
export interface RampStops {
	readonly light: ColorStop;
	readonly dark: ColorStop | null;
}

/**
 * A ramp stop in each appearance: its light value, and its dark one where the
 * stylesheet writes one of its own. None under `dark: { mode: off }`
 * (docs/theming.md), nor for a `fixed` ramp, which keeps its light value in
 * both; otherwise the mirrored stop ({@link computeDarkStop}). What the
 * contrast check measures (theme/contrast.ts), and what {@link rampSides}
 * writes.
 */
export function rampStops(
	def: GenerativeColor,
	stop: number,
	darkConfig: DarkModeConfig,
): RampStops {
	const noDark = darkConfig.mode === "off" || def.dark?.strategy === "fixed";
	return {
		light: generateStop(def, stop),
		dark: noDark ? null : computeDarkStop(def, stop, darkConfig),
	};
}

/** {@link rampStops} as the stylesheet writes them. */
function rampSides(def: GenerativeColor, stop: number, darkConfig: DarkModeConfig): ColorSides {
	const { light, dark } = rampStops(def, stop, darkConfig);
	return {
		light: formatOklch(light.l, light.c, light.h),
		dark: dark === null ? null : formatOklch(dark.l, dark.c, dark.h),
	};
}

/**
 * The values a color writes into the stylesheet: what the emitter prints
 * (theme/emit.ts), and the swatches and the contrast check read, so the three
 * cannot disagree:
 *
 * - `dark: { mode: off }` writes light values only (docs/theming.md), but for
 *   the poles, which keep `light-dark()`;
 * - a ramp's stops are {@link rampSides};
 * - a pair's dark side is the value it names;
 * - a single value is the same in every appearance.
 *
 * Null for a color with no value of its own to write, a keyword or an alias,
 * and for a ramp asked for no stop.
 */
export function appearances(
	def: ColorDefinition,
	stop: number | null,
	darkConfig: DarkModeConfig,
): ColorSides | null {
	switch (def.type) {
		case "generative":
			return stop === null ? null : rampSides(def, stop, darkConfig);
		case "pair":
			return {
				light: def.light,
				dark: darkConfig.mode === "off" && !isPole(def) ? null : def.dark,
			};
		case "explicit":
			return { light: def.value, dark: null };
		default:
			return null;
	}
}
