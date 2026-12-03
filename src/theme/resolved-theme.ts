/**
 * The shape of a resolved theme: what `resolveDirectives` hands every later
 * layer — the engine, the token layer, the editor toolkit, a snapshot.
 *
 * Types only, so a layer that reads a theme names them without importing the
 * directive grammar. The model behind a part of it lives with that part: the
 * colours, the fluid ranges, the corner shape, the preflight categories.
 */

import type { FontSlot } from "../fonts/model.js";
import type { ColorDefinition } from "./colors.js";
import type { DarkModeConfig } from "./dark-mode.js";
import type { CornerShape } from "./corner-shape.js";
import type { FluidConfig, FluidFamily, FluidRange } from "./fluid.js";
import type { PreflightConfig } from "./preflight.js";
import type { FlatScaleRecords } from "./scales.js";

export interface TextSize {
	fontSize: string;
	lineHeight: string;
}

export interface AnimationDefinition {
	shorthand: string;
	keyframes: string;
}

/**
 * The scales a theme carries: the colour palette, the spacing base, and the
 * named scales the directives fill. `ResolvedTheme` is these, read-only, plus
 * everything else the resolver settles — dark mode, preflight, the custom
 * utilities and variants, the sources, the layer — and is the shape every layer
 * after the resolver reads. This is the part of it that has a value before any
 * directive runs (`emptyTheme`, theme/defaults.ts).
 */
export interface ThemeScales extends FlatScaleRecords {
	spacing: {
		base: string;
	};
	colors: Record<string, ColorDefinition>;
	text: Record<string, TextSize>;
	weights: Record<string, number>;
	fluid: FluidConfig;
	/** What `@fluid text` and `@fluid spacing` state, each absent until a block names it. */
	familyFluid: Partial<Record<FluidFamily, FluidConfig>>;
	animations: Record<string, AnimationDefinition>;
	/** Named radii from `@rounded { roof: 24px; }` — each one makes the class
	 *  `rounded-<name>` and the token `--rounded-<name>`. A name that matches a
	 *  built-in radius keyword replaces it; RI-1124 warns at definition. */
	radii: Record<string, string>;
	/** Named viewport ranges from `@fluid <name> { min; max; }` — each one makes
	 *  the scope class `fluid-<name>` and the tokens `--fluid-<name>-{min,max}`.
	 *  Ranges carry no unit: the ramp unit is baked per family. */
	fluidRanges: Record<string, FluidRange>;
	fonts: FontSlot[];
}

export interface CustomUtility {
	name: string;
	functional: boolean;
	body: string;
}

/**
 * A `@custom` variant, by what it wraps the rule in: a selector list written
 * against `&` (`&:hover, &:focus`), or an at-rule — `@custom any-hover (@media
 * (any-hover: hover))` inline, or a block's `@media … { @slot; }` — with a
 * selector inside it when the block states both.
 */
export type CustomVariant =
	| { readonly kind: "selector"; readonly name: string; readonly selector: string }
	| {
			readonly kind: "at-rule";
			readonly name: string;
			readonly atRule: string;
			/** The selector the block form states inside the at-rule, if it states one. */
			readonly selector?: string;
	  };

/** The corners `@rounded <shape>` asks for. */
export interface Corner {
	readonly shape: CornerShape;
	/**
	 * Multiplier applied to `border-radius` inside `@supports (corner-shape:
	 * <shape>)` so that — in browsers that do render the shape — radii are
	 * bumped to match the visual weight a plain round corner would have at the
	 * raw radius in non-supporting browsers. The shape's default
	 * (theme/corner-shape.ts), unless the `@rounded` body's `--corner-scale`
	 * says otherwise.
	 */
	readonly scale: number;
}

/**
 * One `@source`: the classes `inline("…")` lists, or a glob the scanner walks —
 * excluded from the walk when it is `not "…"`. Every pattern is the author's,
 * validated as relative to the project; the globs discovery finds in installed
 * packages reach the scan as a separate, trusted input (scanner/sources.ts).
 */
export type SourceDirective =
	| { readonly kind: "inline"; readonly classes: readonly string[] }
	| { readonly kind: "glob"; readonly pattern: string; readonly negated: boolean };

/**
 * `@cascade`: the `@layer` the generated output is written in. Either one
 * layer holds all of it (`@cascade utilities;`), or the base and the utilities
 * each go in a layer of their own, or in none, under an optional order
 * statement (`@cascade { order: …; base: …; utilities: …; }`).
 */
export type LayerConfig =
	| { readonly mode: "one"; readonly name: string }
	| {
			readonly mode: "split";
			readonly order: readonly string[] | null;
			readonly base: string | null;
			readonly utilities: string | null;
	  };

/**
 * A custom-property registration: the structured form of a CSS `@property` rule,
 * from an `@register` directive or an engine slot (`SlotRegistration`). `syntax`
 * is stored already quoted (e.g. `"<length>"`) so it can be emitted verbatim.
 * `initial` is optional only when `syntax` is the universal `"*"`; the parser
 * drops typed registrations that lack one (a typed `@property` without
 * `initial-value` is invalid CSS and silently ignored by browsers).
 */
export interface PropertyRegistration {
	readonly name: string;
	readonly syntax: string;
	/** Whether the property inherits; false where it is left out. */
	readonly inherits?: boolean;
	readonly initial?: string;
}

/** The scales as a resolved theme holds them: each one read-only. */
type SettledScales = {
	readonly [Scale in keyof ThemeScales]: ThemeScales[Scale] extends readonly (infer Item)[]
		? readonly Item[]
		: Readonly<ThemeScales[Scale]>;
};

/**
 * A theme once every directive is read: its scales ({@link ThemeScales}, the
 * part with a value before any directive runs), and what the resolver settles
 * beside them.
 */
export interface ResolvedTheme extends SettledScales {
	readonly darkConfig: Readonly<DarkModeConfig>;
	/**
	 * The corner shape `@rounded <shape>` set, and its compensation — or `null`
	 * when no `@rounded` named one, and the compiler emits no `corner-shape`
	 * rule.
	 */
	readonly corner: Corner | null;
	readonly preflight: Readonly<PreflightConfig>;
	readonly customUtilities: readonly CustomUtility[];
	readonly customVariants: readonly CustomVariant[];
	readonly sources: readonly SourceDirective[];
	readonly layer: LayerConfig | null;
	/** Custom properties registered via `@register` → emitted as `@property` rules. */
	readonly registeredProperties: readonly PropertyRegistration[];
}

/**
 * A theme while the resolver builds it: each field replaced whole as a
 * directive settles it, and what a field holds as read-only as the finished
 * theme's, so the resolver hands back the theme it built, as it is.
 */
export type WritableTheme = { -readonly [K in keyof ResolvedTheme]: ResolvedTheme[K] };
