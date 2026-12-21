/**
 * The color domain model — what a `@color` entry is, and what the build makes
 * of one: the definitions, the shipped palette, the builtin colours and the
 * poles, which `--color-*` variables an entry stands for, and the two lookups
 * by input — what a name means as an alias source ({@link colorNamed}) and what
 * a variable holds ({@link colorToken}). What a palette's names mean is worked
 * out once per palette ({@link paletteIndex}), and every lookup reads that.
 */

import { varArgument, wholeCall } from "../../css/calls.js";
import { asciiLowercase } from "../../chars.js";
import { CSS_NAME_RE } from "../../css/names.js";
import { getOrCreate, weakMemo } from "../../memo.js";
import { chainEnd } from "../chains.js";
import { CSS_NAMED_COLORS, splitColorStop } from "../../vocabulary/colors.js";
import { isOwnKey } from "../../records.js";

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
 * A theme's palette, by entry name. Read-only: a palette is read once it is
 * whole, and what is worked out from it is kept for as long as it lives
 * ({@link paletteIndex}).
 */
export type Palette = Readonly<Record<string, ColorDefinition>>;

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

/** Whether `name` is one of the {@link POLES}. */
export function isPoleName(name: string): name is PoleName {
	return Object.hasOwn(POLES, name);
}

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
export const DEFAULT_COLORS: Palette = Object.freeze({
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
	if (isOwnKey(BUILTIN_COLORS, name)) {
		return { from: "builtin", def: { type: "keyword", value: BUILTIN_COLORS[name] } };
	}
	if (Object.hasOwn(colors, name)) return { from: "palette", def: colors[name] };
	if (isPoleName(name)) return { from: "builtin", def: POLES[name] };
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
 * variables an entry has ({@link colorVariables}).
 *
 * `accent: mid; mid: brand;` resolves `accent` to `brand`'s definition. Each
 * name in the chain means what {@link colorNamed} says, so a chain may end on a
 * special color (`line: white`, `fg: current`, which read as a keyword) or a
 * pole (`surface: paper`). The walk is safe on the cyclic input RI-1107 only
 * warns about: the colors stay in the theme, so every consumer has to survive
 * them. Each start is walked once per palette ({@link paletteIndex}).
 */
export function resolveAliasTarget(colors: Palette, source: string): AliasTarget {
	return getOrCreate(paletteIndex(colors).aliasEnds, source, (start) => walkAlias(colors, start));
}

/** The walk {@link resolveAliasTarget} answers by, done afresh. */
function walkAlias(colors: Palette, source: string): AliasTarget {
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

/** The `--color-*` variables an entry stands for — see {@link colorVariables}. */
export type ColorVariableShape = ColorVariables["shape"];

/**
 * Which `--color-*` variables an entry stands for, and the definition they are
 * written from:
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
 * none of them can name a variable the build does not write. Read off the
 * palette's index ({@link paletteIndex}), which works it out once per entry.
 */
export function colorVariables(colors: Palette, name: string): ColorVariables | null {
	return paletteIndex(colors).entries.get(name)?.variables ?? null;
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
 *    ({@link colorVariables} `single`), which shadows a stop of the same
 *    spelling (`red-500` beside `red`) and the pole of its name;
 * 2. **a stop of a ramp**, its name split off the whole (vocabulary/colors.ts,
 *    `splitColorStop`);
 * 3. **a pole** ({@link POLES}), which every theme writes.
 *
 * The whole names, the first and the last, are the index's
 * ({@link PaletteIndex}'s `tokens`), so only a stop is worked out here: a pole
 * has no dash, and is never a stop's spelling.
 *
 * Null for a name no variable is written under: a whole ramp, a keyword, an
 * alias whose chain ends nowhere, and a name the theme does not hold.
 */
export function colorToken(colors: Palette, token: string): ColorToken | null {
	const index = paletteIndex(colors);
	const whole = index.tokens.get(token);
	if (whole !== undefined) return whole;
	const split = splitColorStop(token);
	if (split === null) return null;
	const ramp = index.entries.get(split[0])?.variables;
	return ramp?.shape === "stops"
		? { kind: "stop", ramp: split[0], stop: split[1], def: ramp.target }
		: null;
}

// ---------------------------------------------------------------------------
// The palette's index
// ---------------------------------------------------------------------------

/** One entry of the palette that stands for variables, as {@link PaletteIndex} holds it. */
export interface PaletteEntry {
	readonly name: string;
	/** The entry as written: an alias stays one. */
	readonly def: ColorDefinition;
	readonly variables: ColorVariables;
	/**
	 * The name an alias names, which its variables refer to so the emitted CSS
	 * mirrors the chain the author wrote; null for an entry that is no alias.
	 */
	readonly source: string | null;
}

/**
 * What a palette's names mean, worked out once per palette: every lookup of
 * this module reads it, so each rule about names — a stop shadowed by an entry
 * of its whole name, a pole replaced by an entry, an alias followed to where
 * its chain ends — is applied in one place.
 */
export interface PaletteIndex {
	/**
	 * Each entry that stands for variables ({@link colorVariables}), in the
	 * palette's order. An alias whose chain ends nowhere is not among them.
	 */
	readonly entries: ReadonlyMap<string, PaletteEntry>;
	/**
	 * What each whole-name `--color-<token>` holds ({@link colorToken}): the
	 * poles no entry replaces, in {@link POLES}' order, then each entry of shape
	 * `single`. A stop is not listed: a ramp has a variable for every stop a
	 * stylesheet reads.
	 */
	readonly tokens: ReadonlyMap<string, ColorToken>;
	/** Where an alias chain starting at each name ends, filled as asked ({@link resolveAliasTarget}). */
	readonly aliasEnds: Map<string, AliasTarget>;
}

/**
 * The palette's {@link PaletteIndex}, built the first time it is asked for and
 * held as long as the palette is. A palette is read only once it is whole, and
 * the resolver freezes it then, so the index never goes stale.
 */
export const paletteIndex: (colors: Palette) => PaletteIndex = weakMemo(buildIndex);

function buildIndex(colors: Palette): PaletteIndex {
	const entries = new Map<string, PaletteEntry>();
	const tokens = new Map<string, ColorToken>();
	// Filled here rather than through `resolveAliasTarget`, which asks for the
	// index this is still building.
	const aliasEnds = new Map<string, AliasTarget>();
	const endOf = (source: string) =>
		getOrCreate(aliasEnds, source, (start) => walkAlias(colors, start));
	for (const [name, def] of Object.entries(colors)) {
		const variables = variablesOf(def, endOf);
		if (variables === null) continue;
		const source = def.type === "alias" ? def.source : null;
		entries.set(name, { name, def, variables, source });
	}
	for (const [name, def] of Object.entries(POLES) as [PoleName, PairColor][]) {
		// An entry of a pole's name that writes a variable of its own replaces it.
		if (entries.get(name)?.variables.shape === "single") continue;
		tokens.set(name, { kind: "pole", name, def });
	}
	for (const { name, def, variables } of entries.values()) {
		if (variables.shape === "single") tokens.set(name, { kind: "entry", name, def });
	}
	return { entries, tokens, aliasEnds };
}

/**
 * An entry's {@link ColorVariables}, its alias followed to where `endOf` says
 * its chain ends: null for a chain that ends nowhere.
 */
function variablesOf(
	def: ColorDefinition,
	endOf: (source: string) => AliasTarget,
): ColorVariables | null {
	if (def.type === "keyword") return { shape: "inline", target: def };
	if (def.type !== "alias") return standingFor(def);
	const end = endOf(def.source);
	return end.kind === "color" ? standingFor(end.def) : null;
}

/** The variables an entry has whose value is `target`, itself or through an alias. */
function standingFor(target: ValueColor): ColorVariables {
	return target.type === "generative" ? { shape: "stops", target } : { shape: "single", target };
}
