/**
 * The reference ramp (theme/color/ramp.ts): a generative colour's stops, sampled from
 * one even-APCA lightness curve, and `appearances`, the one statement of what a
 * colour writes in each appearance — a ramp's dark stop is the lightness of its
 * mirror stop (`1000 - suffix`) in the light stop's own tone. The stops are
 * read as the numbers `rampStops` gives, and the `oklch()` each is written as
 * is tested once.
 */

import { describe, expect, it } from "vitest";
import { apcaContrast, cssColorApcaY, oklchApcaY } from "../../src/theme/color/apca.js";
import { formatOklch, gamutSafeChroma } from "../../src/theme/color/color-space.js";
import type { GenerativeColor } from "../../src/theme/color/colors.js";
import type { ColorStop } from "../../src/theme/color/ramp.js";
import { DEFAULT_DARK_CONFIG } from "../../src/theme/dark-mode.js";
import { appearances } from "../../src/theme/color/appearances.js";
import { REFERENCE_STOPS, rampStops } from "../../src/theme/color/ramp.js";
import { FIXTURE_COLORS, NEUTRAL, VIVID } from "../helpers/fixtures/fixture-colors.js";
import { DARK_OFF, paletteOf } from "./palette.js";

/** A chroma that fits the sRGB gamut at every lightness, so no stop is clamped. */
const MUTED: GenerativeColor = { type: "generative", chroma: 0.05, hue: 92, parabolic: true };

/** A ramp stop's light side. */
const lightStop = (def: GenerativeColor, stop: number): ColorStop =>
	rampStops(def, stop, DEFAULT_DARK_CONFIG).light;

/** A ramp stop's dark side, under the default dark mode unless `config` says otherwise. */
function darkStop(def: GenerativeColor, stop: number, config = DEFAULT_DARK_CONFIG): ColorStop {
	const { dark } = rampStops(def, stop, config);
	if (dark === null) throw new Error(`stop ${stop} has no dark side`);
	return dark;
}

/** The lightness a suffix samples, whatever the colour. */
const lightnessOf = (suffix: number): number => lightStop(NEUTRAL, suffix).l;

/** Every suffix a stop may have. */
const EVERY_SUFFIX = Array.from({ length: 999 }, (_, i) => i + 1);

describe("a stop's lightness", () => {
	it("samples the even-APCA ramp, from near-white to near-black", () => {
		// Even perceived-contrast spacing: matches the reference to <0.005 in the
		// light half and descends to near-black, so the ramp spans both poles.
		expect(lightnessOf(50)).toBeCloseTo(0.9668, 3);
		expect(lightnessOf(500)).toBeCloseTo(0.663, 3);
		expect(lightnessOf(950)).toBeCloseTo(0.045, 3);
	});

	it("decreases monotonically, inside (0, 1), across 1–999", () => {
		let prev = Number.POSITIVE_INFINITY;
		for (const n of EVERY_SUFFIX) {
			const l = lightnessOf(n);
			expect(l).toBeGreaterThan(0);
			expect(l).toBeLessThan(1);
			expect(l).toBeLessThanOrEqual(prev);
			prev = l;
		}
	});

	it("hugs both poles at the extremes, at a visible near-white and near-black", () => {
		expect(lightnessOf(1)).toBeCloseTo(0.98, 2);
		expect(lightnessOf(999)).toBeCloseTo(0.02, 2);
	});
});

describe("a ramp stop", () => {
	it("samples the reference lightness for its suffix", () => {
		// Low suffix → light. Suffix 276 lands around 0.82.
		const stop = lightStop(FIXTURE_COLORS.error, 276);
		expect(stop.l).toBeCloseTo(0.82, 1);
	});

	it("takes any suffix, the lower one always the lighter", () => {
		const [light, dark] = [276, 724].map((suffix) => lightStop(FIXTURE_COLORS.error, suffix));
		expect(light.l).toBeCloseTo(0.82, 1);
		expect(dark.l).toBeCloseTo(0.46, 1);
		expect(light.l).toBeGreaterThan(dark.l);
	});

	it("darkens monotonically with the suffix, whatever the colour", () => {
		for (const [name, def] of Object.entries(FIXTURE_COLORS)) {
			const stops = REFERENCE_STOPS.map((suffix) => lightStop(def, suffix));
			for (let i = 1; i < stops.length; i++) {
				expect(stops[i].l, `${name}-${REFERENCE_STOPS[i]}`).toBeLessThan(stops[i - 1].l);
			}
		}
	});

	it("is inside the sRGB gamut at every stop", () => {
		// The gamut holds a chroma that the clamp hands back as it was asked for.
		for (const [name, def] of Object.entries(FIXTURE_COLORS)) {
			for (const suffix of [...REFERENCE_STOPS, 1, 276, 724, 999]) {
				const stop = lightStop(def, suffix);
				expect(gamutSafeChroma(stop.l, stop.c, stop.h), `${name}-${suffix}`).toBe(stop.c);
			}
		}
	});

	it("keeps the hue within a degree and a half of the base", () => {
		// The lightness-dependent hue fan is gone: hue = base + a sub-degree drift
		// captured from the reference, so every stop sits close to 222°.
		for (const suffix of REFERENCE_STOPS) {
			expect(Math.abs(lightStop(FIXTURE_COLORS.info, suffix).h - 222)).toBeLessThanOrEqual(1.5);
		}
	});

	it("gives a neutral zero chroma and a constant hue", () => {
		for (const suffix of REFERENCE_STOPS) {
			expect(lightStop(FIXTURE_COLORS.theme, suffix)).toMatchObject({ c: 0, h: 0 });
		}
	});

	it("peaks the chroma at stop 500", () => {
		const [s50, s500, s950] = [50, 500, 950].map((suffix) =>
			lightStop(FIXTURE_COLORS.error, suffix),
		);
		expect(s500.c).toBeGreaterThan(s50.c);
		expect(s500.c).toBeGreaterThan(s950.c);
	});
});

describe("a ramp stop's dark side", () => {
	it("is the mirror stop's lightness, in the light stop's tone", () => {
		// The modes share one luminance ramp, reverse-aligned, so neither reads
		// lighter than the other. A chroma the gamut cannot hold at the mirror
		// lightness is clamped, never raised.
		for (const def of [NEUTRAL, MUTED, FIXTURE_COLORS.info, VIVID]) {
			for (const n of [25, 100, 200, 300, 500, 700, 900, 975]) {
				const light = lightStop(def, n);
				const dark = darkStop(def, n);
				const label = `chroma ${def.chroma}, stop ${n}`;
				expect(dark.l, label).toBe(lightStop(def, 1000 - n).l);
				expect(dark.h, label).toBe(light.h);
				expect(dark.c, label).toBeLessThanOrEqual(light.c);
				// Where the chroma fits, the tone is the same in both modes.
				if (def === NEUTRAL || def === MUTED) expect(dark.c, label).toBe(light.c);
			}
		}
		// Stop 500 is its own mirror, so it is one colour in both modes.
		const pivot = appearances(VIVID, 500, DEFAULT_DARK_CONFIG);
		expect(pivot?.dark).toBe(pivot?.light);
	});

	it("moves its tone by the dark mode's hue shift and a `shift` override, not its lightness", () => {
		const shifted = darkStop(
			{ ...VIVID, dark: { strategy: "shift", chromaDelta: 0, hueDelta: 10 } },
			200,
			{
				...DEFAULT_DARK_CONFIG,
				hueShift: 5,
			},
		);
		expect(shifted.l).toBe(lightStop(VIVID, 800).l);
		expect(shifted.h).toBeCloseTo(lightStop(VIVID, 200).h + 15, 6);
	});

	it("keeps a pair of stops' perceived contrast within 3 Lc between the modes", () => {
		// The point of mirroring: a square on a surface reads with the same APCA
		// contrast in both modes, with the polarity reversed — darker than its
		// surface in light mode, lighter in dark. Measured above the low clip,
		// where neither mode's contrast is zeroed; near black, APCA's soft clamp
		// leaves up to 3 Lc between them.
		const lc = (text: ColorStop, ground: ColorStop) =>
			apcaContrast(oklchApcaY(text), oklchApcaY(ground));
		const surface = 100;
		for (const square of [250, 400, 600, 800]) {
			const light = lc(lightStop(NEUTRAL, square), lightStop(NEUTRAL, surface));
			const dark = lc(darkStop(NEUTRAL, square), darkStop(NEUTRAL, surface));
			expect(light, `${square} on ${surface}`).toBeGreaterThan(10);
			expect(dark, `${square} on ${surface}`).toBeLessThan(-10);
			expect(Math.abs(light + dark), `${square} on ${surface}`).toBeLessThanOrEqual(3);
		}
	});

	it("lightens monotonically with the suffix", () => {
		for (const def of [FIXTURE_COLORS.info, NEUTRAL]) {
			let prev = Number.NEGATIVE_INFINITY;
			for (const n of EVERY_SUFFIX) {
				const { l } = darkStop(def, n);
				expect(l, `stop ${n}`).toBeGreaterThanOrEqual(prev);
				prev = l;
			}
		}
	});

	it("puts the darkest surface at a visible near-black, and the lightest text near white", () => {
		// Stop 25 in dark mode is the darkest usable surface: not crushed to pure
		// black, and close to the black page.
		const low = darkStop(NEUTRAL, 25).l;
		expect(low).toBeGreaterThan(0.005);
		expect(low).toBeLessThan(0.06);
		// Stop 975 in dark mode is the lightest text.
		expect(darkStop(NEUTRAL, 975).l).toBeGreaterThan(0.95);
	});

	it("changes by a small step between adjacent suffixes in both modes, with no cliff", () => {
		for (const def of [NEUTRAL, FIXTURE_COLORS.info]) {
			let prev: { light: number; dark: number } | null = null;
			for (const n of EVERY_SUFFIX) {
				const step = { light: lightStop(def, n).l, dark: darkStop(def, n).l };
				if (prev !== null) {
					expect(Math.abs(step.dark - prev.dark), `dark step at ${n}`).toBeLessThanOrEqual(0.03);
					expect(Math.abs(step.light - prev.light), `light step at ${n}`).toBeLessThanOrEqual(0.03);
				}
				prev = step;
			}
		}
	});
});

describe("appearances", () => {
	it("gives a ramp a mirrored dark stop, and none when fixed or under mode: off", () => {
		expect(appearances(VIVID, 500, DEFAULT_DARK_CONFIG)?.dark).toMatch(/^oklch\(/);
		expect(
			appearances({ ...VIVID, dark: { strategy: "fixed" } }, 500, DEFAULT_DARK_CONFIG)?.dark,
		).toBeNull();
		expect(appearances(VIVID, 500, DARK_OFF)?.dark).toBeNull();
		expect(appearances(VIVID, null, DEFAULT_DARK_CONFIG)).toBeNull();
	});

	it("writes a ramp stop as the `oklch()` of its numbers, which measures as they do", () => {
		const written = ({ l, c, h }: ColorStop) => formatOklch(l, c, h);
		for (const def of [VIVID, NEUTRAL, MUTED]) {
			for (const stop of REFERENCE_STOPS) {
				const { light, dark } = rampStops(def, stop, DEFAULT_DARK_CONFIG);
				const sides = appearances(def, stop, DEFAULT_DARK_CONFIG);
				expect(sides).toEqual({ light: written(light), dark: dark && written(dark) });
				expect(cssColorApcaY(written(light))).toBe(oklchApcaY(light));
			}
		}
	});

	it("gives a pair its dark side unless mode is off, a single value none, and a keyword nothing", () => {
		const { pair, single, clear } = paletteOf(
			"pair: #fff / #000; single: #f00; clear: transparent;",
		);
		expect(appearances(pair, null, DEFAULT_DARK_CONFIG)).toEqual({ light: "#fff", dark: "#000" });
		expect(appearances(pair, null, DARK_OFF)).toEqual({ light: "#fff", dark: null });
		expect(appearances(single, null, DEFAULT_DARK_CONFIG)).toEqual({ light: "#f00", dark: null });
		expect(appearances(clear, null, DEFAULT_DARK_CONFIG)).toBeNull();
	});
});

it("lists the canonical stops once", () => {
	expect(REFERENCE_STOPS).toEqual(Array.from({ length: 19 }, (_, i) => 50 + i * 50));
	expect(Object.isFrozen(REFERENCE_STOPS)).toBe(true);
});
