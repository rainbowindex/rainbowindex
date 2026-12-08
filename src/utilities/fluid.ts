/**
 * The fluid ramp: how a fluid utility writes a value that grows with the
 * viewport, for the two families that have one — `text-fluid-*`
 * (utilities/text-size.ts) and the `<side>-fluid-*` spacing roots
 * (utilities/spacing.ts).
 *
 * Both read one ramp, settled once per family by {@link fluidRamp}: its unit,
 * and the viewport range it runs over, each falling back the
 * same way — the family's own `@fluid text` / `@fluid spacing`, then `@fluid`,
 * then the family's default — and one rule for a range too narrow to ramp
 * across. Every clamp() is then written by {@link rampClamp}, which rounds once
 * and orders the bounds once. The bound variables and their numeric range are
 * theme/fluid.ts's, which `--theme()` and the token layer read too.
 */

import { type FluidFamily, fluidBoundExprs, fluidRange } from "../theme/fluid.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { roundTo } from "../text.js";

/** The unit a family ramps in when no `@fluid` body says. Type ramps along the
 *  inline axis, so a vertical writing mode ramps by its line. */
const FAMILY_UNITS: Readonly<Record<FluidFamily, string>> = Object.freeze({
	text: "vi",
	spacing: "vw",
});

/**
 * How far a spacing step grows across the range: a step `n` ramps from `n` to
 * `n × multiplier`. Type has none, since it ramps between two sizes.
 */
export function spacingMultiplier(theme: ResolvedTheme): number {
	return theme.familyFluid.spacing?.multiplier ?? theme.fluid.multiplier ?? 2;
}

/** One family's settled ramp. */
export interface FluidRamp {
	/** The viewport unit the ramp is written in. */
	readonly unit: string;
	/** The range's lower bound, and its width, as CSS: the `:root` variables the
	 *  ramp reads at use time, so a runtime override of either retargets it. */
	readonly minExpr: string;
	readonly rangeExpr: string;
}

/**
 * The ramp a family's fluid utilities write with, or null when the theme gives
 * it no range to ramp across: no `@fluid` states both bounds (the package ships
 * none), or the range is empty or inverted — the one degenerate range, the one
 * `@fluid` reports as RI-1024. A fluid utility resolves only on a ramp.
 */
export function fluidRamp(theme: ResolvedTheme, family: FluidFamily): FluidRamp | null {
	const bounds = fluidRange(theme, family);
	if (bounds === null || bounds.max <= bounds.min) return null;
	const { min, range } = fluidBoundExprs(family);
	return {
		unit: theme.familyFluid[family]?.unit ?? theme.fluid.unit ?? FAMILY_UNITS[family],
		minExpr: min,
		rangeExpr: range,
	};
}

/** A rem length rounded to the thousandth every fluid value is written at. */
export function remOf(value: number): number {
	return roundTo(value, 3);
}

/**
 * The ramp itself: `start` at the range's lower bound, rising by `diff` across
 * it. Both are CSS — a rem literal, a variable, an expression.
 */
export function rampInterpolation(ramp: FluidRamp, start: string, diff: string): string {
	return `calc(${start} + ${diff} * ((100${ramp.unit} - ${ramp.minExpr}) / ${ramp.rangeExpr}))`;
}

/**
 * One end of a ramp: a rem length the ramp is computed from, written as `css`
 * where that is given (a theme size's variable) and as the rem literal
 * otherwise; or a CSS expression known only at run time (`[2rem]`, `(--x)`).
 */
export type Endpoint =
	| { readonly rem: number; readonly css?: string }
	| { readonly rem?: undefined; readonly css: string };

const cssOf = (end: Endpoint): string => end.css ?? `${end.rem}rem`;

/**
 * `clamp()` from `start` to `end` across the ramp. Descending pairs are legal —
 * the value shrinks as the viewport grows — so the bounds are ordered while the
 * ramp keeps its signed slope, and the output stays bounded either way.
 *
 * Two rem ends bake the slope as a rem literal and order the bounds by number;
 * an end known only at run time switches the whole expression to CSS
 * arithmetic, ordered by `min()`/`max()`.
 */
export function rampClamp(ramp: FluidRamp, start: Endpoint, end: Endpoint): string {
	if (start.rem !== undefined && end.rem !== undefined) {
		const diff = remOf(end.rem - start.rem);
		const [lower, upper] = start.rem <= end.rem ? [start, end] : [end, start];
		return `clamp(${cssOf(lower)}, ${rampInterpolation(ramp, `${start.rem}rem`, `${diff}rem`)}, ${cssOf(upper)})`;
	}
	const a = cssOf(start);
	const b = cssOf(end);
	return `clamp(min(${a}, ${b}), ${rampInterpolation(ramp, a, `(${b} - ${a})`)}, max(${a}, ${b}))`;
}
