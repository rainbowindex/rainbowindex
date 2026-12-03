/**
 * Color swatches and theme-token introspection for editor tooling.
 *
 * Resolves a theme color (and stop) to concrete light/dark colors — the values
 * the CSS variable emitter writes (`appearances` in theme/ramp.ts) — plus an
 * sRGB hex conversion for completion-item swatches and sidebar chips.
 * Pure computation, no IO.
 */

import { type ColorDefinition, colorNamed } from "./colors.js";
import { cssColorToHex } from "./color-text.js";
import { resolveColorValue } from "./color-value.js";
import { appearances } from "./ramp.js";
import type { ResolvedTheme } from "./resolved-theme.js";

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

function swatchFromCss(css: string): SwatchColor {
	return { css, hex: cssColorToHex(css) };
}

/**
 * Resolve a theme color name (+ stop, for generative palettes) to concrete
 * light/dark swatch colors — exactly the values the emitted CSS variables
 * carry. Theme-defined colors always win, mirroring the emitter (a user
 * `@color { white: … }` palette emits `--color-white-*` variables that suffixed
 * utilities resolve against); a name the theme does not define means what
 * {@link colorNamed} says. Returns null for unknown names, unresolvable aliases,
 * and keyword colors with no concrete value (transparent, currentColor).
 *
 * The chain is followed by {@link resolveColorValue}, the same resolver the APCA
 * check measures through, so a swatch and a contrast warning cannot read one
 * token as two different colors.
 */
export function resolveColorSwatch(
	theme: ResolvedTheme,
	name: string,
	stop = 500,
): ColorSwatch | null {
	const entry = Object.hasOwn(theme.colors, name)
		? theme.colors[name]
		: colorNamed(theme.colors, name)?.def;
	if (entry === undefined) return null;
	const resolved = resolveColorValue(theme.colors, entry);
	// A chain that ends nowhere readable — a dangling name (RI-1105), a cycle
	// (RI-1107), a reference to a stop no ramp has.
	if (resolved === null) return null;
	const def: ColorDefinition = resolved.def;
	// A keyword paints its value where that is a color: `white` and `black`, in
	// every appearance. `transparent`, `currentColor` and a CSS color name have
	// no concrete value this can read.
	if (def.type === "keyword") {
		const swatch = swatchFromCss(def.value);
		return swatch.hex === null ? null : { light: swatch, dark: null };
	}
	// A reference that named a stop names the color; the caller's stop is what a
	// palette is asked for when nothing named one. The values are the ones the
	// emitter prints (`appearances`), so a pair under `mode: off` and a `fixed`
	// ramp show no dark swatch, as the stylesheet holds no dark value for them.
	const sides = appearances(def, resolved.stop ?? stop, theme.darkConfig);
	if (sides === null) return null;
	return {
		light: swatchFromCss(sides.light),
		dark: sides.dark === null ? null : swatchFromCss(sides.dark),
	};
}
