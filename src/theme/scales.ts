/**
 * The flat scales: the directives whose body is `name: value` entries, merged
 * into one string-keyed theme record, where each name is the token
 * `--<directive>-<name>`. Every layer treats them alike — the registry gives
 * each one the same row, enumeration offers the names, a ladder reads a class
 * value off them and `generate-tokens` writes them — and takes what it needs
 * from the scale's row here instead of naming the scale again.
 *
 * Theme-level data: a directive's name beside the theme record it fills. It
 * sits with the theme, below the directive layer and the utility layer, so
 * that both read it without either reaching the other — a ladder needs the
 * record a scale lives in, and must not load a parser to learn it.
 */

import { escapeIdent } from "../css/escape.js";

/** A W3C design-token `$type`, as `generate-tokens` writes one. */
export type DesignTokenType =
	| "dimension"
	| "number"
	| "duration"
	| "cubicBezier"
	| "shadow"
	| "color"
	| "fontFamily"
	| "fontWeight";

/** One of the {@link FLAT_SCALES}. */
interface FlatScale {
	/**
	 * The theme record the body's entries merge into: a field of the theme by
	 * construction, since the theme's flat scales are these rows
	 * ({@link FlatScaleRecords}).
	 */
	readonly field: string;
	/**
	 * The class family the scale's names belong to: a colon-less `name { … }` in
	 * the body defines a utility in it, and RI-1124 asks it whether an entry
	 * takes over a built-in class. Null for `@breakpoint`, whose names are
	 * variants.
	 */
	readonly family: string | null;
	/** What each value is, in the design tokens `generate-tokens` writes. */
	readonly tokenType: DesignTokenType;
	/**
	 * The set of a token usage (theme/tokens/token-refs.ts) that records the scale's
	 * names a stylesheet reads, which are the variables `:root` writes.
	 */
	readonly usage: string;
}

/**
 * The scales, each under the name of the directive that declares it. That
 * every key is a directive type is checked where the registry makes a row of
 * each (directives/registry.ts), which this module does not read.
 *
 * Row order is the order RI-1124 reports the scales in.
 */
export const FLAT_SCALES = {
	breakpoint: {
		field: "breakpoints",
		family: null,
		tokenType: "dimension",
		usage: "usedBreakpoints",
	},
	shadow: { field: "shadows", family: "shadow", tokenType: "shadow", usage: "usedShadows" },
	blur: { field: "blur", family: "blur", tokenType: "dimension", usage: "usedBlurs" },
	z: { field: "z", family: "z", tokenType: "number", usage: "usedZIndices" },
	leading: { field: "leading", family: "leading", tokenType: "number", usage: "usedLeading" },
	tracking: {
		field: "tracking",
		family: "tracking",
		tokenType: "dimension",
		usage: "usedTracking",
	},
	opacity: { field: "opacity", family: "opacity", tokenType: "number", usage: "usedOpacities" },
	duration: {
		field: "duration",
		family: "duration",
		tokenType: "duration",
		usage: "usedDurations",
	},
	ease: { field: "easing", family: "ease", tokenType: "cubicBezier", usage: "usedEasings" },
} as const satisfies Readonly<Record<string, FlatScale>>;

/** The directive that declares a flat scale: a key of {@link FLAT_SCALES}. */
export type FlatScaleDirective = keyof typeof FLAT_SCALES;

/** The flat scales as the theme holds them, each under its record's name: `easing`, `shadows`, `z`, … */
export type FlatScaleRecords = {
	[Directive in FlatScaleDirective as (typeof FLAT_SCALES)[Directive]["field"]]: Record<
		string,
		string
	>;
};

/** The flat scales as the theme holds them, each record what `make` gives for its field. */
export function flatScaleRecords(
	make: (field: keyof FlatScaleRecords) => Record<string, string>,
): FlatScaleRecords {
	const records: Record<string, Record<string, string>> = {};
	for (const { field } of Object.values(FLAT_SCALES)) records[field] = make(field);
	// Built from the rows, which are exactly the record's fields.
	return records as FlatScaleRecords;
}

/** The directives whose scale is one record of names: the flat scales, and `@rounded`'s radii. */
export type KeyedScaleDirective = FlatScaleDirective | "rounded";

/**
 * The record `directive` fills in `theme`: a flat scale's, under its
 * {@link FLAT_SCALES} field, or the radii `@rounded` names, which is no flat
 * scale (it also states a corner shape) but keeps its names the same way.
 */
export function scaleRecord(
	theme: Readonly<FlatScaleRecords> & { readonly radii: Readonly<Record<string, string>> },
	directive: KeyedScaleDirective,
): Readonly<Record<string, string>> {
	return directive === "rounded" ? theme.radii : theme[FLAT_SCALES[directive].field];
}

/**
 * The key a scale gives the *bare* class: `@rounded { --DEFAULT: 0.25rem; }` is
 * what `rounded` reads, and `@shadow` and `@blur` use it for the same purpose.
 * It is the one uppercase name the engine itself reads, and no class carries
 * it — `rounded-DEFAULT` is not a class any scanner extracts, so enumeration
 * offers it as the bare root. The theme holds it under this name however it
 * was written ({@link BARE_SCALE_SPELLING}).
 */
export const BARE_SCALE_KEY = "DEFAULT";

/**
 * How a stylesheet writes {@link BARE_SCALE_KEY}. Biome, Prettier and Oxfmt
 * all fold a declaration's name to lower case, so `DEFAULT:` comes back as
 * `default:` — a named entry, which leaves the bare class unbound with no
 * warning. A name with two leading dashes is a custom property's, whose case
 * every formatter keeps. `DEFAULT:` is still read too.
 */
const BARE_SCALE_SPELLING = "--DEFAULT";

/** The key a scale's entry is held under: the bare key in either spelling, any other as written. */
export function scaleKeyOf(written: string): string {
	return written === BARE_SCALE_SPELLING ? BARE_SCALE_KEY : written;
}

/**
 * A scale's key as a stylesheet writes it, so that every formatter parses it
 * and keeps it: the bare key as {@link BARE_SCALE_SPELLING}, a key that begins
 * with a digit as its escape (`2xl` as `\32 xl`, which the key reader decodes),
 * any other as it is. What the Tailwind preset and `migrate` write.
 */
export function writtenScaleKey(key: string): string {
	return key === BARE_SCALE_KEY ? BARE_SCALE_SPELLING : escapeIdent(key);
}
