/**
 * The global corner shape: what `@rounded <shape>` may name, the radius each
 * shape takes to keep a round corner's visual weight, and the rules the token
 * layer writes for one.
 */

import { printBlock, printDeclaration } from "../css/print.js";
import type { ResolvedTheme } from "./resolved-theme.js";

/**
 * Keyword corner-shape values. `superellipse(N)` is represented separately
 * as `{ superellipse: N }` since the numeric parameter isn't a keyword.
 * Single source for the type, the scale table below, and the @rounded
 * modifier parser (directives/scales.ts, `parseRoundedModifier`).
 */
export const CORNER_SHAPE_KEYWORDS = [
	"round",
	"scoop",
	"bevel",
	"notch",
	"square",
	"squircle",
] as const;

export type CornerShapeKeyword = (typeof CORNER_SHAPE_KEYWORDS)[number];

export type CornerShape = CornerShapeKeyword | { superellipse: number };

/**
 * Per-shape multiplier applied to `border-radius` inside
 * `@supports (corner-shape: <shape>)`, so that in browsers that render the
 * shape, radii are bumped to match the visual weight a plain round corner
 * would have at the raw radius in non-supporting browsers. (A squircle at
 * equal radius reads smaller/tighter than a round corner — the multiplier
 * compensates.)
 *
 * Defaults: `round`, `square`, `notch` stay at 1 (no compensation — either
 * the default already, or already reads as heavy as an equivalent round).
 * `bevel` uses 0.8 (sharp corners look heavier, so radius shrinks),
 * `scoop` uses 1.2, `squircle` and `superellipse(N)` use 1.6.
 */
const DEFAULT_CORNER_SCALE: Readonly<Record<CornerShapeKeyword, number>> = {
	round: 1,
	square: 1,
	notch: 1,
	bevel: 0.8,
	scoop: 1.2,
	squircle: 1.6,
};

/** Default scale for `superellipse(N)` — users override via `--corner-scale`. */
const DEFAULT_SUPERELLIPSE_SCALE = 1.6;

/**
 * The compensation a shape is written with until `--corner-scale` says
 * otherwise. A keyword's is {@link DEFAULT_CORNER_SCALE}'s; `superellipse(N)`
 * takes {@link DEFAULT_SUPERELLIPSE_SCALE}, since its visual weight isn't
 * straightforwardly derivable from N.
 */
export function defaultCornerScale(shape: CornerShape): number {
	return typeof shape === "string" ? DEFAULT_CORNER_SCALE[shape] : DEFAULT_SUPERELLIPSE_SCALE;
}

/**
 * The global corner shape: a `corner-shape` rule for the document, and an
 * `@supports` block that bumps `--ri-rounded-scale` on browsers that *do*
 * render the configured shape, so `border-radius` compensates for the visual
 * tightening shapes like squircle exhibit at equal radius versus plain round
 * corners.
 *
 * Non-supporting browsers ignore the `corner-shape` declaration entirely and
 * render raw round corners at the unbumped radius — which matches what the
 * user authored in `rounded-*` utilities, so nothing extra is needed.
 *
 * Null when no shape was configured (`corner` is null).
 */
export function cornerShapeBlock(theme: ResolvedTheme): string | null {
	if (theme.corner === null) return null;
	const { shape, scale } = theme.corner;
	const value = typeof shape === "string" ? shape : `superellipse(${shape.superellipse})`;
	const shapeRule = [
		printBlock(":root", [printDeclaration("corner-shape", value)]),
		printBlock("*, ::before, ::after", [printDeclaration("corner-shape", "inherit")]),
	].join("\n");
	if (scale === 1) return shapeRule;
	const scaleBlock = printBlock(
		`@supports (corner-shape: ${value})`,
		printBlock(":root", [printDeclaration("--ri-rounded-scale", String(scale))]),
	);
	return `${shapeRule}\n\n${scaleBlock}`;
}
