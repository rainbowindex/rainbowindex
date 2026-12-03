/**
 * The colour definitions the suites share, written once.
 *
 * {@link FIXTURE_COLORS} is the semantic and tonal palette that used to ship
 * in `DEFAULT_COLORS` before the package was trimmed to the achromatic `theme`
 * base alone. It lives here (not in `src/`) because the colour engine — OKLCH
 * ramp generation, gamut clamping, contrast matching, hue shift — still needs
 * realistic, multi-hue input to exercise, with stable, known chroma and hue
 * values, without re-coupling the shipped defaults to a fixed palette. A
 * theme carries it through `withFixtures(["colors"])` (theme.ts); the other
 * former scales are beside it in fixture-layers.ts.
 *
 * Its `theme` entry is the one that is not the shipped one: it is flat
 * (`parabolic: false`), an achromatic ramp without the reference bell, where
 * the shipped `DEFAULT_COLORS.theme` is {@link NEUTRAL}, which theme.test.ts
 * holds. A suite that means the shipped neutral reads {@link NEUTRAL}.
 *
 * Beside it: the shipped neutral, one vivid ramp, and the matrix of entry
 * shapes that the emitter (theme/emit.test.ts) and the shape reader
 * (theme/colors.test.ts) are both held to — two halves of one contract, which
 * two copies of the matrix could let drift.
 */

import type {
	ColorDefinition,
	ColorVariableShape,
	GenerativeColor,
} from "../../src/theme/colors.js";
import type { TokenDeclaration } from "../../src/css/print.js";
import { type DarkModeConfig, DEFAULT_DARK_CONFIG } from "../../src/theme/dark-mode.js";
import { colorDeclarations } from "../../src/theme/emit.js";

/** The former default palette (see the module doc): every entry generative. */
export const FIXTURE_COLORS: Record<string, Extract<ColorDefinition, { type: "generative" }>> = {
	error: { type: "generative", chroma: 0.35, hue: 32, parabolic: true },
	warning: { type: "generative", chroma: 0.37, hue: 62, parabolic: true },
	alert: { type: "generative", chroma: 0.35, hue: 103, parabolic: true },
	success: { type: "generative", chroma: 0.35, hue: 154, parabolic: true },
	expired: { type: "generative", chroma: 0.06, hue: 161, parabolic: true },
	info: { type: "generative", chroma: 0.24, hue: 222, parabolic: true },
	general: { type: "generative", chroma: 0.38, hue: 296, parabolic: true },
	theme: {
		type: "generative",
		chroma: 0,
		hue: 0,
		parabolic: false,
	},
	lichen: {
		type: "generative",
		chroma: 0.02,
		hue: 109,
		parabolic: false,
	},
	clay: {
		type: "generative",
		chroma: 0.03,
		hue: 73,
		parabolic: false,
	},
	lake: {
		type: "generative",
		chroma: 0.02,
		hue: 194,
		parabolic: false,
	},
	storm: {
		type: "generative",
		chroma: 0.03,
		hue: 254,
		parabolic: false,
	},
	lavender: {
		type: "generative",
		chroma: 0.02,
		hue: 294,
		parabolic: false,
	},
};

/** The shipped neutral, `DEFAULT_COLORS.theme`: no chroma, the reference bell. */
export const NEUTRAL: GenerativeColor = Object.freeze({
	type: "generative",
	chroma: 0,
	hue: 0,
	parabolic: true,
});

/** A ramp with colour in it, `0.18 330`. */
export const VIVID: GenerativeColor = Object.freeze({
	type: "generative",
	chroma: 0.18,
	hue: 330,
	parabolic: true,
});

/** One entry of {@link SHAPE_MATRIX}: its definition, and the variables it stands for. */
export interface ShapeRow {
	readonly def: ColorDefinition;
	readonly shape: ColorVariableShape | null;
}

/**
 * Every shape an entry can have, aliases included: a ramp and an alias onto
 * one (`stops`), a value, a pair and an alias onto any of them or onto a
 * keyword (`single`), a keyword (`inline`), and an alias whose chain ends in a
 * cycle or nowhere (no variable at all).
 */
export const SHAPE_MATRIX: readonly (readonly [name: string, row: ShapeRow])[] = [
	["brand", { def: VIVID, shape: "stops" }],
	["accent", { def: { type: "alias", source: "brand" }, shape: "stops" }],
	["surface", { def: { type: "explicit", value: "#fff" }, shape: "single" }],
	["panel", { def: { type: "alias", source: "surface" }, shape: "single" }],
	["duo", { def: { type: "pair", light: "#fff", dark: "#000" }, shape: "single" }],
	// A keyword is written into each rule; an alias onto one holds it.
	["clear", { def: { type: "keyword", value: "transparent" }, shape: "inline" }],
	["cleared", { def: { type: "alias", source: "clear" }, shape: "single" }],
	["danger", { def: { type: "alias", source: "tomato" }, shape: "single" }],
	["loop", { def: { type: "alias", source: "pool" }, shape: null }],
	["pool", { def: { type: "alias", source: "loop" }, shape: null }],
	["dangling", { def: { type: "alias", source: "nothing" }, shape: null }],
];

/** {@link SHAPE_MATRIX} as the palette it is. */
export const SHAPE_COLORS: Readonly<Record<string, ColorDefinition>> = Object.fromEntries(
	SHAPE_MATRIX.map(([name, { def }]) => [name, def]),
);

/**
 * What a build is asked to write: the stops read of each ramp, and the names
 * read whole — one set of colour names to the writer, as the usage scan keeps
 * them (`red-500` for stop 500 of `red`).
 */
export interface ColorDemand {
	readonly darkConfig?: DarkModeConfig;
	readonly stops?: ReadonlyMap<string, ReadonlySet<number>>;
	/** The names read whole; every name of the palette when left out. */
	readonly singles?: ReadonlySet<string>;
}

/**
 * The `--color-*` declarations a build writes for `colors` under `demand`
 * (`colorDeclarations`): no stop unless one is asked for, and every entry's own
 * variable unless `singles` says which.
 */
export function writtenColors(
	colors: Readonly<Record<string, ColorDefinition>>,
	{
		darkConfig = DEFAULT_DARK_CONFIG,
		stops = new Map(),
		singles = new Set(Object.keys(colors)),
	}: ColorDemand = {},
): TokenDeclaration[] {
	const read = [...stops].flatMap(([name, at]) => [...at].map((stop) => `${name}-${stop}`));
	return colorDeclarations(colors, darkConfig, new Set([...singles, ...read]));
}
