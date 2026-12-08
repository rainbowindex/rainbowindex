/**
 * Color swatches for editor tooling: the light and dark values a resolved
 * color writes, as the stylesheet holds them, each with an sRGB hex for a
 * completion item's swatch or a sidebar chip. Pure computation, no IO.
 */

import type { DarkModeConfig } from "../dark-mode.js";
import { cssColorToHex } from "./color-text.js";
import { type ResolvedColor, resolveColorName } from "./color-value.js";
import { appearances } from "./appearances.js";
import type { ResolvedTheme } from "../resolved-theme.js";

// ---------------------------------------------------------------------------
// Swatch resolution
// ---------------------------------------------------------------------------

export interface SwatchColor {
	/** CSS color text (`oklch(…)`, or the definition's own value verbatim). */
	css: string;
	/** sRGB hex, or null when the CSS text isn't convertible. */
	hex: string | null;
}

export interface ColorSwatch {
	light: SwatchColor;
	/** Null when the theme's dark mode is off or the color has no dark form. */
	dark: SwatchColor | null;
}

/** The stop a palette is asked for when nothing names one. */
const SWATCH_STOP = 500;

function swatchFromCss(css: string): SwatchColor {
	return { css, hex: cssColorToHex(css) };
}

/**
 * The swatch of a resolved color: exactly the values its variables carry
 * (`appearances`), so a pair under `mode: off` and a `fixed` ramp show no dark
 * swatch, as the stylesheet holds no dark value for them. A color that names
 * a stop is that stop; `stop` is what a whole ramp is asked for. Null for no
 * color (a chain that ends nowhere readable — a dangling name, a cycle, a
 * reference to a stop no ramp has) and for a keyword with no concrete value
 * (`transparent`, `currentColor`, a CSS color name).
 */
export function swatchOf(
	resolved: ResolvedColor | null,
	darkConfig: DarkModeConfig,
	stop = SWATCH_STOP,
): ColorSwatch | null {
	if (resolved === null) return null;
	const { def } = resolved;
	// A keyword paints its value where that is a color: `white` and `black`, in
	// every appearance.
	if (def.type === "keyword") {
		const swatch = swatchFromCss(def.value);
		return swatch.hex === null ? null : { light: swatch, dark: null };
	}
	const sides = appearances(def, resolved.stop ?? stop, darkConfig);
	if (sides === null) return null;
	return {
		light: swatchFromCss(sides.light),
		dark: sides.dark === null ? null : swatchFromCss(sides.dark),
	};
}

/**
 * The swatch of a theme color by its palette name (+ stop, for a generative
 * palette), read by {@link resolveColorName}: the palette's own entry first,
 * then what the name means without one. Null for an unknown name, an
 * unresolvable alias, and a keyword with no concrete value.
 */
export function resolveColorSwatch(
	theme: ResolvedTheme,
	name: string,
	stop = SWATCH_STOP,
): ColorSwatch | null {
	return swatchOf(resolveColorName(theme.colors, name), theme.darkConfig, stop);
}
