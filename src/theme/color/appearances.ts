/**
 * What a color writes into the stylesheet in each appearance: its light value,
 * and its dark value where the stylesheet writes one of its own. The policy of
 * every color kind under dark mode lives here — `dark: { mode: off }`, a
 * `fixed` ramp, a pair's dark side, the poles' exception — and the stylesheet
 * is printed from it and every measurement of a color reads it, so a swatch, a
 * contrast warning and the stylesheet cannot disagree.
 */

import { formatOklch } from "./color-space.js";
import { type ColorDefinition, type GenerativeColor, POLES } from "./colors.js";
import type { DarkModeConfig } from "../dark-mode.js";
import { rampStops } from "./ramp.js";

/** What a color writes into the stylesheet: its light value, and its dark value where it has one of its own. */
export interface ColorSides {
	readonly light: string;
	readonly dark: string | null;
}

/** Whether `def` is one of the {@link POLES} themselves, rather than a palette entry. */
function isPole(def: ColorDefinition): boolean {
	return def === POLES.paper || def === POLES.ink;
}

/** A ramp stop's {@link rampStops} as the stylesheet writes them. */
function rampSides(def: GenerativeColor, stop: number, darkConfig: DarkModeConfig): ColorSides {
	const { light, dark } = rampStops(def, stop, darkConfig);
	return {
		light: formatOklch(light.l, light.c, light.h),
		dark: dark === null ? null : formatOklch(dark.l, dark.c, dark.h),
	};
}

/**
 * The values a color writes into the stylesheet:
 *
 * - `dark: { mode: off }` writes light values only (docs/theming.md), but for
 *   the poles, which keep `light-dark()`;
 * - a ramp's stops are its {@link rampStops}, with no dark side for a `fixed`
 *   ramp;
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
