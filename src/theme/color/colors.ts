/**
 * The color domain model — what a `@color` entry is, and what the build makes
 * of one: the definitions, the shipped palette, the builtin colours and the
 * poles, which `--color-*` variables an entry stands for, and the two lookups
 * by input — what a name means as an alias source ({@link colorNamed}) and what
 * a variable holds ({@link colorToken}).
 */

import { varArgument, wholeCall } from "../../css/calls.js";
import { asciiLowercase } from "../../chars.js";
import { CSS_NAME_RE } from "../../css/names.js";
import { chainEnd } from "../chains.js";
import { CSS_NAMED_COLORS, splitColorStop } from "../../vocabulary/colors.js";

/** Per-color dark mode override strategy. */
export type ColorDarkOverride =
	| { strategy: "mirror" }
	| { strategy: "fixed" }
	| { strategy: "shift"; chromaDelta: number; hueDelta: number };

/** A generative colour, `brand: 0.18 330;`: a ramp of 19 stops with automatic dark mode. */
export interface GenerativeColor {
	type: "generative";
	chroma: number;
	hue: number;
	/** Whether the chroma follows the reference bell across the ramp, or stays flat. */
	parabolic: boolean;
	dark?: ColorDarkOverride;
	/** Whether the palette gets a `[data-theme="<name>"]` block that re-points `theme`. */
	themeable?: boolean;
}

/** A single value, `accent: oklch(0.72 0.21 330);`. */
export interface ExplicitColor {
	type: "explicit";
	value: string;
}

/** A value with no variable of its own, written into each rule that uses it. */
export interface KeywordColor {
	type: "keyword";
	value: string;
}

/** A light and a dark value, `surface: oklch(0.98 0 0) / oklch(0.15 0 0);`. */
export interface PairColor {
	type: "pair";
	light: string;
	dark: string;
}

/** Another colour's name, `theme: brand;`, read through its variables. */
export interface AliasColor {
	type: "alias";
	source: string;
}

export type ColorDefinition =
	| GenerativeColor
	| ExplicitColor
	| KeywordColor
	| PairColor
	| AliasColor;

/** A definition that holds a value of its own, which is where an alias chain ends. */
export type ValueColor = Exclude<ColorDefinition, AliasColor>;

/**
 * The fixed special colours and the CSS each is: every theme has them, a class
 * writes the value where it is used, and no palette entry replaces one
 * ({@link colorNamed}).
 */
export const BUILTIN_COLORS = Object.freeze({
	transparent: "transparent",
	current: "currentColor",
	inherit: "inherit",
	black: "oklch(0 0 0)",
	white: "oklch(1 0 0)",
} as const);

/** One of the {@link BUILTIN_COLORS}. */
type BuiltinColorName = keyof typeof BUILTIN_COLORS;

/**
 * The poles: `paper` is white in light mode and black in dark, `ink` the
 * reverse. A theme writes each as `light-dark()` whatever `@color` declares and
 * whatever its dark mode (docs/theming.md), and an entry of the same name
 * replaces it.
 */
export const POLES = Object.freeze({
	paper: { type: "pair", light: BUILTIN_COLORS.white, dark: BUILTIN_COLORS.black },
	ink: { type: "pair", light: BUILTIN_COLORS.black, dark: BUILTIN_COLORS.white },
} as const satisfies Record<string, PairColor>);

/** One of the {@link POLES}. */
export type PoleName = keyof typeof POLES;

// ---------------------------------------------------------------------------
// The colour variables: `--color-<token>`, written and read
// ---------------------------------------------------------------------------

/** How every colour variable begins: the colour family's prefix. */
export const COLOR_PREFIX = "color";

/** The custom property a colour token is written to: `red-500` → `--color-red-500`. */
export function colorProperty(token: string): string {
	return `--${COLOR_PREFIX}-${token}`;
}

/** A reference to a colour token's variable: `red-500` → `var(--color-red-500)`. */
export function colorVariable(token: string): string {
	return `var(${colorProperty(token)})`;
}

/**
 * The token a value that is one `var(--color-<token>)` and nothing else reads,
 * or null: what a stop reference is stored as (`paper: grey-450` is
 * `var(--color-grey-450)`) and the longhand of a bare name. Read as CSS reads a
 * call (css/calls.ts), so `VAR( --color-brand )` reads `brand`. A reference with
 * a fallback is the author's own chain, and stays the text it is. The reader of
 * what {@link colorVariable} writes; a stylesheet's references are read by the
 * usage scan's grammar (theme/tokens/token-refs.ts, `COLOR_VAR_REF_RE`).
 */
export function colorVariableName(text: string): string | null {
	const call = wholeCall(text);
	if (call?.name !== "var") return null;
	const { name, fallback } = varArgument(call.inner);
	const prefix = colorProperty("");
	if (fallback !== null || !name.startsWith(prefix)) return null;
	const token = name.slice(prefix.length);
	return CSS_NAME_RE.test(token) ? token : null;
}

/**
 * The palette every theme starts from, frozen through: each theme copies it,
 * and nothing writes into it. Only the achromatic `theme` palette ships: it is
 * the neutral base every project re-tints via `@color { theme: <chroma>
 * <hue>; }` or a `[data-theme]` override. No semantic or tonal palettes
 * (error, info, success, …) are bundled — a project declares exactly the
 * colors it needs with `@color` directives, so nothing unused reaches the
 * emitted token layer.
 */
export const DEFAULT_COLORS: Readonly<Record<string, ColorDefinition>> = Object.freeze({
	theme: Object.freeze<GenerativeColor>({
		type: "generative",
		chroma: 0,
		hue: 0,
		parabolic: true,
	}),
});

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/**
 * Where the colour a bare name means comes from ({@link colorNamed}).
 * `builtin`: a special colour — `white`, `current`, `paper` — which every class
 * reads as itself. `palette`: the theme's own entry, whatever the palette holds
 * (`D`: a palette still being read holds values not yet written). `css`: the
 * colour CSS has of that name.
 */
export type NamedColor<D = ColorDefinition> =
	| { readonly from: "palette"; readonly def: D }
	| { readonly from: "builtin" | "css"; readonly def: ColorDefinition };

/**
 * The colour a bare name means as an alias source — a value's side, a link of
 * an alias chain, the check that an alias resolves. A reader that asks by a
 * palette name for a swatch reads the palette first instead
 * (theme/color/color-value.ts, `resolveColorName`), and a reader of a `--color-*`
 * variable reads {@link colorToken}.
 *
 * 1. **A fixed special colour** ({@link BUILTIN_COLORS}), always, inlined
 *    where it is used. A class reads it so (`bg-white` is `oklch(1 0 0)`
 *    whatever the palette holds), and a palette entry of that name is reported
 *    as one that never applies (RI-1124), so a value that names it means it
 *    too.
 * 2. **The palette's entry**, once the whole palette is assembled, which is
 *    also what `paper` and `ink` mean in a theme that defines them.
 * 3. **A pole the palette does not define** ({@link POLES}).
 * 4. **The colour CSS has of that name**, which is what makes `@color {
 *    danger: tomato; }` compile. The single-value form is the alias spelling —
 *    a bare word reads as a reference first — so `tomato` arrives as an alias
 *    source, and it is only once the palette is whole that "no colour of that
 *    name" can be told from "not yet declared". The names are CSS's own,
 *    matched case-insensitively as CSS matches them.
 *
 * Undefined for a name that is none of these, which `[RI-1105]` reports.
 */
export function colorNamed<D = ColorDefinition>(
	colors: Readonly<Record<string, D>>,
	name: string,
): NamedColor<D> | undefined {
	if (Object.hasOwn(BUILTIN_COLORS, name)) {
		const value = BUILTIN_COLORS[name as BuiltinColorName];
		return { from: "builtin", def: { type: "keyword", value } };
	}
	if (Object.hasOwn(colors, name)) return { from: "palette", def: colors[name] };
	if (Object.hasOwn(POLES, name)) return { from: "builtin", def: POLES[name as PoleName] };
	if (!CSS_NAMED_COLORS.has(asciiLowercase(name))) return undefined;
	return { from: "css", def: { type: "keyword", value: name } };
}

/** Where an alias chain ends. */
export type AliasTarget =
	| { readonly kind: "color"; readonly name: string; readonly def: ValueColor }
	/** A name in the chain the theme does not define — RI-1105 reports it. */
	| { readonly kind: "missing"; readonly name: string }
	/** The chain returns to a name it already passed — RI-1107 reports it. */
	| { readonly kind: "circular" };

/**
 * Follow an alias chain to the definition it ultimately names: the walker of
 * alias chains, for emission, validation, and every reader that asks which
 * variables an entry has ({@link colorVariableShape}).
 *
 * `accent: mid; mid: brand;` resolves `accent` to `brand`'s definition. Each
 * name in the chain means what {@link colorNamed} says, so a chain may end on a
 * special color (`line: white`, `fg: current`, which read as a keyword) or a
 * pole (`surface: paper`). The walk is safe on the cyclic input RI-1107 only
 * warns about: the colors stay in the theme, so every consumer has to survive
 * them.
 */
export function resolveAliasTarget(
	colors: Record<string, ColorDefinition>,
	source: string,
): AliasTarget {
	const end = chainEnd(source, (name) => {
		const def = colorNamed(colors, name)?.def;
		return def?.type === "alias" ? def.source : undefined;
	});
	if (end === null) return { kind: "circular" };
	const def = colorNamed(colors, end)?.def;
	return def === undefined || def.type === "alias"
		? { kind: "missing", name: end }
		: { kind: "color", name: end, def };
}

/**
 * An entry's variables, and the definition they are written from: where an
 * alias's chain ends, the entry itself otherwise.
 */
export type ColorVariables =
	| { readonly shape: "stops"; readonly target: GenerativeColor }
	| { readonly shape: "single"; readonly target: ExplicitColor | PairColor | KeywordColor }
	| { readonly shape: "inline"; readonly target: KeywordColor };

/** The `--color-*` variables an entry stands for — see {@link colorVariableShape}. */
export type ColorVariableShape = ColorVariables["shape"];

/**
 * Which `--color-*` variables an entry stands for:
 *
 * - `stops` — one per stop, `--color-<name>-<stop>`: a ramp, and an alias
 *   whose chain ends on one;
 * - `single` — one of its own, `--color-<name>`: an explicit value, a pair,
 *   and an alias ending on any color that is not a ramp — a keyword included,
 *   whose value the alias's variable then holds;
 * - `inline` — none: a keyword entry, written into each rule that uses it;
 * - null — none, because there is nothing to stand for: a name the theme does
 *   not define, and an alias whose chain ends nowhere (RI-1105, RI-1107).
 *
 * The one answer the emitter writes by and every reader of a variable checks
 * against — a color utility's suffix, `--theme()` and its suggestions — so
 * none of them can name a variable the build does not write.
 */
export function colorVariableShape(
	colors: Record<string, ColorDefinition>,
	name: string,
): ColorVariableShape | null {
	return colorVariables(colors, name)?.shape ?? null;
}

/** An entry's {@link ColorVariables}, or null where {@link colorVariableShape} is. */
export function colorVariables(
	colors: Record<string, ColorDefinition>,
	name: string,
): ColorVariables | null {
	if (!Object.hasOwn(colors, name)) return null;
	const def = colors[name];
	if (def.type === "keyword") return { shape: "inline", target: def };
	if (def.type !== "alias") return standingFor(def);
	const end = resolveAliasTarget(colors, def.source);
	return end.kind === "color" ? standingFor(end.def) : null;
}

/** The variables an entry has whose value is `target`, itself or through an alias. */
function standingFor(target: ValueColor): ColorVariables {
	return target.type === "generative" ? { shape: "stops", target } : { shape: "single", target };
}

/**
 * What writes `--color-<token>`: an entry of the whole name whose shape is
 * `single`, a stop of a ramp (`red-500` on `red`, its alias followed to the
 * ramp it ends on), or a pole.
 */
export type ColorToken =
	| {
			readonly kind: "entry";
			readonly name: string;
			/** The entry as written: an alias stays one, for a reader that follows it. */
			readonly def: ColorDefinition;
	  }
	| {
			readonly kind: "stop";
			/** The entry the stop was named on, an alias of a ramp included. */
			readonly ramp: string;
			readonly stop: number;
			/** The ramp the stop is a stop of, where an alias's chain ends. */
			readonly def: GenerativeColor;
	  }
	| { readonly kind: "pole"; readonly name: PoleName; readonly def: PairColor };

/**
 * What `--color-<token>` holds, for every reader of the variable — what writes
 * it, what answers for it, what measures its colour. Its input is a variable's
 * token, never an alias source ({@link colorNamed}):
 *
 * 1. **An entry of the whole name** that writes a variable of its own
 *    ({@link colorVariableShape} `single`), which shadows a stop of the same
 *    spelling (`red-500` beside `red`) and the pole of its name;
 * 2. **a stop of a ramp**, its name split off the whole (vocabulary/colors.ts,
 *    `splitColorStop`);
 * 3. **a pole** ({@link POLES}), which every theme writes.
 *
 * Null for a name no variable is written under: a whole ramp, a keyword, an
 * alias whose chain ends nowhere, and a name the theme does not hold.
 */
export function colorToken(
	colors: Readonly<Record<string, ColorDefinition>>,
	token: string,
): ColorToken | null {
	if (colorVariableShape(colors, token) === "single") {
		return { kind: "entry", name: token, def: colors[token] };
	}
	const split = splitColorStop(token);
	if (split !== null) {
		const ramp = colorVariables(colors, split[0]);
		if (ramp?.shape === "stops") {
			return { kind: "stop", ramp: split[0], stop: split[1], def: ramp.target };
		}
	}
	if (Object.hasOwn(POLES, token)) {
		const name = token as PoleName;
		return { kind: "pole", name, def: POLES[name] };
	}
	return null;
}
