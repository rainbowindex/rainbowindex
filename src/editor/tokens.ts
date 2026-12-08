/**
 * A theme's token namespaces as plain data, for an editor's sidebar chips and
 * completion detail: no theme internals to traverse.
 */

import type { ColorDefinition } from "../theme/color/colors.js";
import type { FluidRange } from "../theme/fluid.js";
import { REFERENCE_STOPS } from "../theme/color/ramp.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { type FlatScaleRecords, flatScaleRecords } from "../theme/scales.js";

export interface ThemeTokens extends FlatScaleRecords {
	/** Color names with their definition kind — pair with resolveColorSwatch. */
	colors: Array<{ name: string; kind: ColorDefinition["type"] }>;
	colorStops: readonly number[];
	spacingBase: string;
	textSizes: Array<{ name: string; fontSize: string; lineHeight: string }>;
	weights: Record<string, number>;
	/** Named radii from `@rounded { roof: 24px; }` — the class is `rounded-roof`.
	 *  Unnamed radii are spacing multiples and carry no token. */
	radii: Record<string, string>;
	/** Named ranges from `@fluid <name> { min; max; }` — each one makes the scope
	 *  class `fluid-<name>`. A bound absent from the block is absent here. */
	fluidRanges: Record<string, FluidRange>;
	fonts: Array<{ slot: string; family: string }>;
	animations: string[];
}

/** One render-ready view of a theme's token namespaces for sidebar chips and
 *  completion detail — plain data, no theme internals to traverse. */
export function listThemeTokens(theme: ResolvedTheme): ThemeTokens {
	return {
		colors: Object.entries(theme.colors).map(([name, def]) => ({ name, kind: def.type })),
		colorStops: REFERENCE_STOPS,
		spacingBase: theme.spacing.base,
		textSizes: Object.entries(theme.text).map(([name, def]) => ({
			name,
			fontSize: def.fontSize,
			lineHeight: def.lineHeight,
		})),
		...flatScaleRecords((field) => ({ ...theme[field] })),
		weights: { ...theme.weights },
		radii: { ...theme.radii },
		fluidRanges: Object.fromEntries(
			Object.entries(theme.fluidRanges).map(([name, range]) => [name, { ...range }]),
		),
		// A system slot names no family: its stack is the platform's.
		fonts: theme.fonts.map((font) => ({
			slot: font.slot,
			family: font.kind === "system" ? "" : font.family,
		})),
		animations: Object.keys(theme.animations),
	};
}
