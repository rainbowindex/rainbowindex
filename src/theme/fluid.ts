/**
 * The fluid bounds — their variables, the families that fall back to them, the numeric
 * range `utilities/fluid.ts` ramps across, and the `rem` literal `@fluid` and
 * the type scale read a size as.
 */

import { trimCSSWhitespace } from "../chars.js";
import { readDimension } from "../css/numbers.js";
import type { ResolvedTheme } from "./resolved-theme.js";

/** Viewport units, and the container-query units that track a container
 *  instead: the units a `@fluid` ramp can be written in. */
export const FLUID_UNITS = ["vw", "vi", "vmin", "vmax", "cqw", "cqi", "cqmin", "cqmax"] as const;

/** One of the {@link FLUID_UNITS}. */
export type FluidUnit = (typeof FLUID_UNITS)[number];

/** A viewport range: what a named `@fluid <name>` holds. */
export interface FluidRange {
	min?: string;
	max?: string;
}

/** The global `@fluid` body, or a family's: a range, and how the ramp across it is written. */
export interface FluidConfig extends FluidRange {
	unit?: FluidUnit;
	multiplier?: number;
}

/**
 * The fluid bound variables `:root` declares, variable → value, in the order
 * it writes them: the global range, the text and spacing overrides, then each
 * named range. Only a bound `@fluid` states is here. No range ships, and a
 * family override nobody wrote declares nothing: its utilities fall back to
 * `--fluid-min` through {@link fluidBoundExpr}.
 *
 * `--theme()` checks a name against this same table, so it accepts every bound
 * `:root` writes and none it does not.
 */
export function fluidBoundVariables(theme: ResolvedTheme): Readonly<Record<string, string>> {
	const bounds: Record<string, string> = {};
	const add = (prefix: string, range: Readonly<FluidRange> | undefined): void => {
		if (range?.min !== undefined) bounds[`${prefix}-min`] = range.min;
		if (range?.max !== undefined) bounds[`${prefix}-max`] = range.max;
	};
	add("--fluid", theme.fluid);
	for (const family of FLUID_FAMILIES) add(`--fluid-${family}`, theme.familyFluid[family]);
	for (const [name, range] of Object.entries(theme.fluidRanges)) add(`--fluid-${name}`, range);
	return bounds;
}

/**
 * The families a fluid utility ramps, each with a bound override of its own
 * that falls back to the global bound ({@link fluidBoundExpr}) — which is how
 * `--theme()` answers a family bound `@fluid` states none for
 * (theme/variables.ts).
 */
export type FluidFamily = "text" | "spacing";
export const FLUID_FAMILIES: readonly FluidFamily[] = ["text", "spacing"];

/**
 * The CSS expression one end of a fluid family's range is read through, by its
 * utilities and by `--theme()`, mirroring the resolver's
 * `theme.familyFluid[family].min ?? theme.fluid.min` fallback into the cascade
 * via var() fallbacks. Fluid utilities reference the published :root tokens
 * rather than baking the resolved bounds — matching how the rest of the engine
 * treats tokens (plain spacing emits `calc(n * var(--spacing))`, fluid type
 * clamps between `var(--text-*)`) and letting a runtime override of either the
 * family-specific or the global bound retarget the ramp. The clamp() endpoints
 * stay baked, so a degenerate runtime range still can't escape them.
 *
 * `--fluid-scope-{min,max}` sits at the top of the chain: the `fluid-<name>`
 * scope classes set it, custom properties inherit, so a range set on an
 * ancestor retargets every fluid ramp underneath — winning over the family
 * override, since scope is the more local intent.
 */
export function fluidBoundExpr(family: FluidFamily, end: "min" | "max"): string {
	return `var(--fluid-scope-${end}, var(--fluid-${family}-${end}, var(--fluid-${end})))`;
}

/** A fluid family's lower bound and the width of its range, as CSS. */
export function fluidBoundExprs(family: FluidFamily): {
	min: string;
	range: string;
} {
	const min = fluidBoundExpr(family, "min");
	const max = fluidBoundExpr(family, "max");
	return { min, range: `calc(${max} - ${min})` };
}

/**
 * The numeric viewport range a fluid family ramps across: the family override
 * when it states a bound, the global `@fluid` range otherwise. `null` when
 * either end is missing or is not a rem length — the package ships no range,
 * so until `@fluid { min; max; }` exists there are no `--fluid-*` tokens to
 * reference and a fluid utility must not resolve at all.
 */
export function fluidRange(
	theme: ResolvedTheme,
	family: FluidFamily,
): { min: number; max: number } | null {
	const override = theme.familyFluid[family];
	const minRaw = override?.min ?? theme.fluid.min;
	const maxRaw = override?.max ?? theme.fluid.max;
	if (minRaw === undefined || maxRaw === undefined) return null;
	const min = parseRemValue(minRaw);
	const max = parseRemValue(maxRaw);
	return min === null || max === null ? null : { min, max };
}

const REM: ReadonlySet<string> = new Set(["rem"]);

/** Parse a plain `<number>rem` literal to its numeric part, or null. */
export function parseRemValue(value: string): number | null {
	return readDimension(trimCSSWhitespace(value), REM)?.value ?? null;
}
