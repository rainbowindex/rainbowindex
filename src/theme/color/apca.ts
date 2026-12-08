/**
 * APCA contrast (WCAG 3 draft — Accessible Perceptual Contrast Algorithm), what
 * RI-1106 measures a color by (theme/color/contrast.ts). Constants from Myndex's
 * APCA-W3 reference implementation.
 */

import { oklchToSrgb } from "./color-space.js";
import { cssColorToSrgb } from "./color-text.js";
import type { ColorStop } from "./ramp.js";

const APCA_MAIN_TRC = 2.4;
const APCA_NORM_BG = 0.56;
const APCA_NORM_TXT = 0.57;
const APCA_REV_TXT = 0.62;
const APCA_REV_BG = 0.65;
const APCA_BLK_THRS = 0.022;
const APCA_BLK_CLMP = Math.SQRT2;
const APCA_SCALE = 1.14;
const APCA_LO_BOW_OFFSET = 0.027;
const APCA_LO_WOB_OFFSET = 0.027;
const APCA_DELTA_Y_MIN = 0.0005;
const APCA_LO_CLIP = 0.1;

/**
 * APCA Y_s — perceptually weighted screen luminance from sRGB display values
 * (0–1).
 *
 * APCA gates contrast on this value rather than the WCAG 2.x relative
 * luminance formula. The 2.4 power on sRGB display values is APCA's
 * intentional simplification of the sRGB transfer.
 */
function srgbToApcaY(r: number, g: number, b: number): number {
	return 0.2126 * r ** APCA_MAIN_TRC + 0.7152 * g ** APCA_MAIN_TRC + 0.0722 * b ** APCA_MAIN_TRC;
}

/** APCA Y for a theme value's color text, or null when {@link cssColorToSrgb}
 *  cannot read it. */
export function cssColorApcaY(css: string): number | null {
	const rgb = cssColorToSrgb(css);
	return rgb === null ? null : srgbToApcaY(...rgb);
}

/** APCA Y for a ramp stop, from its numbers: what {@link cssColorApcaY} reads from the `oklch()` it writes. */
export function oklchApcaY({ l, c, h }: ColorStop): number {
	return srgbToApcaY(...oklchToSrgb(l, c, h));
}

/**
 * APCA Lc contrast value (Myndex W3 algorithm, scaled to ±108).
 *
 * Positive Lc = dark text on light background; negative = light text on
 * dark background. The absolute value is the contrast magnitude. Typical
 * thresholds: |Lc| ≥ 75 (body), ≥ 60 (large text), ≥ 90 (preferred body).
 *
 * Use this in preference to WCAG 2.x for new work: WCAG 2 is known to
 * over- and under-estimate perceived contrast across the lightness range.
 */
export function apcaContrast(yText: number, yBg: number): number {
	if (yText < 0 || yBg < 0) return 0;
	if (Math.max(yText, yBg) < APCA_BLK_THRS) return 0;

	// Soft clamp near black so values just above zero do not produce
	// disproportionate contrast magnitudes.
	const txtY = yText < APCA_BLK_THRS ? yText + (APCA_BLK_THRS - yText) ** APCA_BLK_CLMP : yText;
	const bgY = yBg < APCA_BLK_THRS ? yBg + (APCA_BLK_THRS - yBg) ** APCA_BLK_CLMP : yBg;

	if (Math.abs(bgY - txtY) < APCA_DELTA_Y_MIN) return 0;

	if (bgY > txtY) {
		const sapc = (bgY ** APCA_NORM_BG - txtY ** APCA_NORM_TXT) * APCA_SCALE;
		return sapc < APCA_LO_CLIP ? 0 : (sapc - APCA_LO_BOW_OFFSET) * 100;
	}
	const sapc = (bgY ** APCA_REV_BG - txtY ** APCA_REV_TXT) * APCA_SCALE;
	return sapc > -APCA_LO_CLIP ? 0 : (sapc + APCA_LO_WOB_OFFSET) * 100;
}
