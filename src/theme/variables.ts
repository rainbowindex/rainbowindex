/**
 * The theme's variables: every custom property a theme writes into `:root`,
 * one row per family, in the order `:root` writes them.
 *
 * Four readers take the namespace from here, so none of them can drift from
 * another: `:root` (compile/assembly.ts) writes each family's variables for the
 * tokens a stylesheet reads, `--theme()` (theme/functions.ts) accepts and
 * suggests exactly the names the rows answer, the token scan
 * (theme/token-refs.ts) records a reference under the family whose row it
 * reads, and `generate-tokens` (theme/design-tokens.ts) writes each variable
 * where its row puts it, typed as its row types it. Adding a family, or a
 * variable to one, is an edit to its row — what it is called, what a reference
 * to it may add, the names it answers beyond `:root`, and what type it is.
 */

import { readNumber } from "../css/numbers.js";
import type { TokenDeclaration } from "../css/print.js";
import { fontDeclarations } from "../fonts/emit.js";
import { FLUID_FAMILIES, type FluidFamily, fluidBoundExpr, fluidBoundVariables } from "./fluid.js";
import {
	FONT_SETTINGS_SUFFIXES,
	fontSlot,
	fontSlotNames,
	isBuiltInFontSlot,
	SYSTEM_STACKS,
	slotVariables,
} from "../fonts/model.js";
import { compareCodeUnits } from "../text.js";
import { colorDeclarations } from "./emit.js";
import { resolveColorSwatch } from "./swatch.js";
import type { ReadonlyTokenUsage } from "./token-refs.js";
import { COLOR_PREFIX, colorProperty, colorToken, colorVariableShape, POLES } from "./colors.js";
import { REFERENCE_STOPS } from "./ramp.js";
import type { ResolvedTheme } from "./resolved-theme.js";
import {
	type DesignTokenType,
	FLAT_SCALES,
	type FlatScaleDirective,
	scaleRecord,
} from "./scales.js";

/** One variable a family writes. */
export interface ThemeVariable<Value extends string | null = string | null> {
	/** The token the variable belongs to: the name demand records, and `:root` sorts by. */
	readonly token: string;
	/** The custom property: `--text-lg-leading`. */
	readonly name: string;
	/**
	 * What the variable holds, which `--theme(… inline)` writes. Null where a
	 * pipeline computes it — a colour, a font slot — so there is no literal to
	 * inline.
	 */
	readonly value: Value;
	/**
	 * Where the variable sits in the family's token tree (theme/design-tokens.ts),
	 * the way the row built it rather than read back out of its name: `["lg"]`,
	 * the line height beside it `["lg-leading"]`, a ramp's stop `["brand",
	 * "500"]`. Empty for the one variable a setting is, `--spacing`.
	 */
	readonly path: readonly string[];
	/** The W3C design-token `$type`, or null where the tokens file leaves it out:
	 *  an animation's shorthand, a font's settings. */
	readonly type: DesignTokenType | null;
}

/**
 * The theme's answer for a variable name: the `var()` a stylesheet writes for
 * it, and the literal `--theme(… inline)` writes — null where a pipeline
 * computes the value, a colour or a font slot, so there is none.
 */
export interface ThemeName {
	readonly reference: string;
	readonly literal: string | null;
}

/**
 * The usage set (theme/token-refs.ts, `TokenUsage`) that records the names of a
 * family's tokens a stylesheet reads: a flat scale's, or one of the four the
 * other families name.
 */
export type UsageSet =
	| (typeof FLAT_SCALES)[FlatScaleDirective]["usage"]
	| "usedTextSizes"
	| "usedFonts"
	| "usedAnimations"
	| "usedWeights"
	| "usedColorNames";

/** One family of the theme's variables: everything every reader asks of it. */
export interface ThemeVariableFamily {
	/** `--<prefix>`: how every variable of the family begins. */
	readonly prefix: string;
	/**
	 * The token usage set recording the names a stylesheet reads — the tokens
	 * `:root` writes. Null where no one set says it: a setting, and the radii,
	 * whose names a `@rounded` body reads as raw CSS no usage pass sees, which
	 * `:root` writes whole.
	 */
	readonly used: UsageSet | null;
	/**
	 * What a reference may add after a token's name and still read the token —
	 * a text size's line height, a font slot's settings — so the token scan
	 * (theme/token-refs.ts) records `var(--text-lg-leading)` as the size `lg`
	 * whose row writes it.
	 */
	readonly suffixes?: readonly string[];
	/**
	 * A name the family answers beyond the variables it lists: any stop of a
	 * ramp, which `:root` writes on demand, and a fluid family bound the
	 * utilities read through the global one. Undefined for every other name.
	 */
	readonly beyond?: (theme: ResolvedTheme, name: string) => ThemeName | undefined;
	/** Every variable, in the theme record's order. */
	readonly variables: (theme: ResolvedTheme) => readonly ThemeVariable[];
	/**
	 * What `:root` declares for `demand`, in the order it writes it
	 * (compile/token-layer.ts): a family the theme states writes its values
	 * ({@link stated}), and the colours and the font slots what their own
	 * pipelines compute.
	 */
	readonly declarations: (
		theme: ResolvedTheme,
		demand: ReadonlyTokenUsage,
	) => readonly TokenDeclaration[];
	/**
	 * What `tokens.json` writes for one of the family's variables
	 * (theme/design-tokens.ts), or undefined to leave it out: a stated value as
	 * it is, a colour's light form, a font slot's family.
	 */
	readonly tokenValue: (theme: ResolvedTheme, variable: ThemeVariable) => string | undefined;
}

/**
 * A family whose values the theme states, as `:root` writes them. A setting is
 * written whole, in its own order. A family of tokens is written one name per
 * token something reads, sorted by name; a class writes a token's value itself,
 * so only a `var()` keeps one: a rule that times one property apart from
 * another, or a utility that reads a weight without applying the class that
 * sets it. A family no set records is written whole, sorted.
 */
function stated({
	setting = false,
	variables,
	...row
}: Pick<ThemeVariableFamily, "prefix" | "used" | "suffixes" | "beyond"> & {
	readonly setting?: boolean;
	readonly variables: (theme: ResolvedTheme) => ThemeVariable<string>[];
}): ThemeVariableFamily {
	return {
		...row,
		variables,
		declarations: (theme, demand) => {
			const all = variables(theme);
			const used = row.used === null ? null : demand[row.used];
			const written = setting
				? all
				: all
						.filter(({ token }) => used === null || used.has(token))
						.sort((a, b) => compareCodeUnits(a.token, b.token));
			return written.map(({ name, value }): TokenDeclaration => [name, value]);
		},
		tokenValue: (_theme, { value }) => value ?? undefined,
	};
}

/** `--<prefix>-<token>`, filed in the token tree under `token`. */
function variableOf<Value extends string | null>(
	prefix: string,
	token: string,
	value: Value,
	type: DesignTokenType | null,
	suffix = "",
): ThemeVariable<Value> {
	return { token, name: `--${prefix}-${token}${suffix}`, value, path: [`${token}${suffix}`], type };
}

/** A token family whose variables hold one theme record's values as written. */
function tokens(
	prefix: string,
	used: UsageSet | null,
	type: DesignTokenType | null,
	record: (theme: ResolvedTheme) => Readonly<Record<string, string | number>>,
): ThemeVariableFamily {
	return stated({
		prefix,
		used,
		variables: (theme) =>
			Object.entries(record(theme)).map(([token, value]) =>
				variableOf(prefix, token, String(value), type),
			),
	});
}

/** A flat scale's family: its prefix, record, usage set and type are its FLAT_SCALES row's. */
function scale(directive: FlatScaleDirective): ThemeVariableFamily {
	const { usage, tokenType } = FLAT_SCALES[directive];
	return tokens(directive, usage, tokenType, (theme) => scaleRecord(theme, directive));
}

/** What a reference may add after a text size's name and still read the size. */
const TEXT_LEADING_SUFFIX = "-leading";

/** The family bounds the fluid utilities read through the global one, each's family and end. */
const FLUID_FAMILY_BOUNDS: ReadonlyMap<string, readonly [FluidFamily, "min" | "max"]> = new Map(
	FLUID_FAMILIES.flatMap((family) =>
		(["min", "max"] as const).map((end) => [`--fluid-${family}-${end}`, [family, end]] as const),
	),
);

/**
 * Every family of variables a theme writes, in the order `:root` writes them,
 * which is also the order `--theme()` suggests a name from. Every flat scale
 * has a row, which takes its prefix, its record and its usage set from
 * FLAT_SCALES; __tests__/directives/flat-scales.test.ts holds each scale to
 * reaching both `:root` and `--theme()`.
 */
export const THEME_VARIABLES: readonly ThemeVariableFamily[] = [
	stated({
		prefix: "spacing",
		used: null,
		setting: true,
		variables: (theme) => [
			{
				token: "spacing",
				name: "--spacing",
				value: theme.spacing.base,
				path: [],
				type: "dimension",
			},
		],
	}),
	stated({
		// Only a bound `@fluid` states: no range ships. A family bound it states
		// none for is still read — the utilities fall back to the global bound —
		// so `--theme()` answers it the same way: the global bound's value inline,
		// and the expression the utilities read otherwise ({@link fluidBoundExpr}),
		// which a `fluid-<name>` scope retargets as it does their ramp.
		prefix: "fluid",
		used: null,
		setting: true,
		variables: (theme) =>
			Object.entries(fluidBoundVariables(theme)).map(([name, value]) => ({
				token: name,
				name,
				value,
				path: [name.slice("--fluid-".length)],
				type: "dimension",
			})),
		beyond: (theme, name) => {
			const bound = FLUID_FAMILY_BOUNDS.get(name);
			const literal = bound === undefined ? undefined : theme.fluid[bound[1]];
			return bound === undefined || literal === undefined
				? undefined
				: { reference: fluidBoundExpr(...bound), literal };
		},
	}),
	{
		// The poles, then each entry by its shape: a ramp's canonical
		// stops, or its one variable, or nothing for a keyword, which is inlined
		// at every use. Every other stop 1–999 of a ramp is a variable the token
		// layer writes when a stylesheet reads it.
		// A variable's token is its whole colour token, `brand-500` for a stop, as
		// `usedColorNames` records it; the stops a ramp writes are split off it.
		prefix: COLOR_PREFIX,
		used: "usedColorNames",
		variables: (theme) => [
			...Object.keys(POLES).map((token) => variableOf(COLOR_PREFIX, token, null, "color")),
			...Object.keys(theme.colors).flatMap((token) => {
				const shape = colorVariableShape(theme.colors, token);
				if (shape === "stops") {
					return REFERENCE_STOPS.map((stop) => ({
						token: `${token}-${stop}`,
						name: colorProperty(`${token}-${stop}`),
						value: null,
						path: [token, String(stop)],
						type: "color" as const,
					}));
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
	},
	stated({
		// Two variables per size: the size, and the line height that goes with it,
		// a number or a length.
		prefix: "text",
		used: "usedTextSizes",
		suffixes: [TEXT_LEADING_SUFFIX],
		variables: (theme) =>
			Object.entries(theme.text).flatMap(([token, { fontSize, lineHeight }]) => [
				variableOf("text", token, fontSize, "dimension"),
				variableOf(
					"text",
					token,
					lineHeight,
					readNumber(lineHeight) === null ? "dimension" : "number",
					TEXT_LEADING_SUFFIX,
				),
			]),
	}),
	{
		// The built-in slots and the ones `@font` declares, each with the
		// variables the font pipeline writes for it (`slotVariables`): its stack,
		// and the feature and variation settings where its `@font` sets them. A
		// reference to a setting reads the slot, whose output writes it.
		prefix: "font",
		used: "usedFonts",
		suffixes: FONT_SETTINGS_SUFFIXES,
		variables: (theme) =>
			fontSlotNames(theme.fonts).flatMap((token) =>
				slotVariables(fontSlot(theme.fonts, token) ?? { kind: "system", slot: token }).map(
					({ role, name }) => ({
						token,
						name,
						value: null,
						path: [name.slice("--font-".length)],
						type: role === "family" ? ("fontFamily" as const) : null,
					}),
				),
			),
		declarations: (theme, demand) => fontDeclarations(theme.fonts, demand.usedFonts),
		// A slot's family, or the system stack of a built-in slot that names none.
		tokenValue: (theme, { token }) => {
			const slot = fontSlot(theme.fonts, token);
			if (slot !== undefined && slot.kind !== "system") return slot.family;
			return isBuiltInFontSlot(token) ? SYSTEM_STACKS[token] : undefined;
		},
	},
	scale("shadow"),
	tokens("rounded", null, "dimension", (theme) => scaleRecord(theme, "rounded")),
	tokens("animate", "usedAnimations", null, (theme) =>
		Object.fromEntries(
			Object.entries(theme.animations).map(([name, animation]) => [name, animation.shorthand]),
		),
	),
	scale("duration"),
	scale("ease"),
	scale("breakpoint"),
	tokens("weight", "usedWeights", "fontWeight", (theme) => theme.weights),
	scale("tracking"),
	scale("leading"),
	scale("blur"),
	scale("z"),
	scale("opacity"),
];

/**
 * A colour's value in `tokens.json`: its light form in sRGB hex, not the
 * authored `oklch()`, because the file is read by design tools and hex is the
 * one colour spelling all of them parse. A colour with no hex form — a
 * `color-mix()`, a named colour, a `var()` — is the CSS it is written as.
 * Undefined where no swatch resolves, which leaves the token out. A token is
 * read by the precedence every reader follows (theme/colors.ts, `colorToken`).
 */
function colorTokenValue(theme: ResolvedTheme, token: string): string | undefined {
	const held = colorToken(theme.colors, token);
	const swatch =
		held?.kind === "stop"
			? resolveColorSwatch(theme, held.ramp, held.stop)
			: resolveColorSwatch(theme, token);
	return swatch === null ? undefined : (swatch.light.hex ?? swatch.light.css);
}
