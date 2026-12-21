/**
 * The colours' row of the theme's variables (theme/tokens/variables.ts): which
 * variables a palette writes, the stops it answers beyond them, what `:root`
 * declares for the colours a stylesheet reads, and how `tokens.json` spells a
 * colour. Here, beside the palette's own readers, so a rule about stops or
 * poles is stated where the palette is.
 */

import type { ResolvedTheme } from "../resolved-theme.js";
import { variableOf } from "../tokens/names.js";
import type { ThemeVariableFamily } from "../tokens/variables.js";
import { resolveColorToken } from "./color-value.js";
import { COLOR_PREFIX, colorProperty, colorToken, colorVariables, POLES } from "./colors.js";
import { colorDeclarations } from "./declarations.js";
import { REFERENCE_STOPS } from "./ramp.js";
import { swatchOf } from "./swatch.js";

export const COLOR_VARIABLES: ThemeVariableFamily = {
	// The poles, then each entry by its shape: a ramp's canonical
	// stops, or its one variable, or nothing for a keyword, which is inlined
	// at every use. Every other stop 1–999 of a ramp is a variable the token
	// layer writes when a stylesheet reads it.
	// A variable's token is its whole colour token, `brand-500` for a stop, as
	// `usedColorNames` records it; the stops a ramp writes are split off it.
	prefix: COLOR_PREFIX,
	write: { demand: "usedColorNames" },
	variables: (theme) => [
		...Object.keys(POLES).map((token) => variableOf(COLOR_PREFIX, token, null, "color")),
		...Object.keys(theme.colors).flatMap((token) => {
			const shape = colorVariables(theme.colors, token)?.shape ?? null;
			if (shape === "stops") {
				return REFERENCE_STOPS.map((stop) =>
					variableOf(COLOR_PREFIX, `${token}-${stop}`, null, "color", {
						path: [token, String(stop)],
					}),
				);
			}
			return shape === "single" ? [variableOf(COLOR_PREFIX, token, null, "color")] : [];
		}),
	],
	beyond: (theme, name) =>
		colorToken(theme.colors, name.slice(colorProperty("").length))?.kind === "stop"
			? { reference: `var(${name})`, literal: null }
			: undefined,
	declarations: (theme, demand) =>
		colorDeclarations(theme.colors, theme.darkConfig, demand.usedColorNames),
	tokenValue: (theme, { token }) => colorTokenValue(theme, token),
};

/**
 * A colour's value in `tokens.json`: the light form of what its variable
 * holds ({@link resolveColorToken}), in sRGB hex, not the authored `oklch()`,
 * because the file is read by design tools and hex is the one colour spelling
 * all of them parse. A colour with no hex form — a `color-mix()`, a named
 * colour, a `var()` — is the CSS it is written as. Undefined where no swatch
 * resolves, which leaves the token out.
 */
function colorTokenValue(theme: ResolvedTheme, token: string): string | undefined {
	const swatch = swatchOf(resolveColorToken(theme.colors, token), theme.darkConfig);
	return swatch === null ? undefined : (swatch.light.hex ?? swatch.light.css);
}
