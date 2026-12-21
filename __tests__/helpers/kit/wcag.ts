/**
 * WCAG 2.x arithmetic, for the suite that holds a theme to its ratios: the
 * theme's contrast suite. RI-1106 measures with APCA instead (`src/theme/color/apca.ts`), so
 * nothing in the engine reads this.
 */

import type { Srgba } from "../../../src/theme/color/color-text.js";

/**
 * `top` laid over `below` the way a page paints a translucent color: each
 * channel mixed by `top`'s alpha (source-over), the result as opaque as the two
 * together — opaque when `below` is.
 */
export function compositeOver(top: Srgba, below: Srgba): Srgba {
	const alpha = top[3] + below[3] * (1 - top[3]);
	if (alpha === 0) return [0, 0, 0, 0];
	const channel = (i: number) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / alpha;
	return [channel(0), channel(1), channel(2), alpha];
}

/** WCAG 2.x relative luminance of sRGB display values (0–1). */
function relativeLuminance([r, g, b]: readonly number[]): number {
	const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * The WCAG 2.x contrast ratio of two opaque colors, as sRGB display values
 * (0–1), from 1 to 21 — what success criteria 1.4.3 and 1.4.11 hold text and
 * controls to. An alpha, where one is given, is not read: lay a translucent
 * color over its ground first ({@link compositeOver}).
 */
export function wcagContrast(a: readonly number[], b: readonly number[]): number {
	const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}
