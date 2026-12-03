/**
 * The value grammar the utility families share — a spacing step, a fraction, a
 * negated value — and the CSS keyword lists they write: positions, repeats,
 * blend modes and border styles, each read by more than one root.
 *
 * The keyword lists live here rather than in css/keywords.ts because only the
 * utility families read them; that module holds the lists other layers ask too.
 */

import { DECIMAL_RE, INTEGER_RE } from "../vocabulary/value-types.js";

export function normalizeDecimalToken(value: string): string {
	return value.replaceAll("_", ".");
}

/**
 * A CSS value turned around: `calc(<value> * -1)`. The one spelling of a
 * negated expression, for every value that cannot take a leading `-` — a
 * `calc()`, a `var()`, a token's value, a bracket. A bare number or percentage
 * writes its sign instead (see utilities/ladder.ts).
 */
export function negated(value: string): string {
	return `calc(${value} * -1)`;
}

/**
 * How a value a step read is written under a leading `-`. Each step of a
 * ladder (utilities/ladder.ts) reads its value unsigned and says which of these
 * its spelling takes, and {@link signed} applies it, once, for every step:
 *
 * - `calc`: multiplied, {@link negated} — a token's value, a bracket, a
 *   computed fraction;
 * - `number`: a bare number with its unit, signed by the ladder's rule — a
 *   leading `-` under `sign` (`-z-10` is `-10`), multiplied otherwise;
 * - `prefix`: a precomputed length or percentage, which takes a leading `-`
 *   (`-100%`, `-50%`, `-1px`);
 * - `value`: a number written as one, negated as a number: `zoom-in-50` is
 *   `0.5`, and `-zoom-in-50` is `-0.5`, not `calc(0.5 * -1)`;
 * - `spacing`: a spacing multiple, whose factor goes inside its own `calc()`
 *   ({@link spacingMultiple});
 * - `refuse`: no negative at all — a keyword (`-m-auto` is nothing).
 */
export type SignForm = "calc" | "number" | "prefix" | "value" | "spacing" | "refuse";

/** A value a step read, unsigned, and how it is written under a `-`. */
export interface StepReading {
	readonly css: string;
	readonly form: SignForm;
}

/** How a ladder signs a bare number (`ValueSteps.negate`). */
export type NumberSign = "calc" | "sign";

/**
 * `reading` under the class's sign: as it was read for a positive class, and
 * as its form says for a negative one ({@link SignForm}), with `rule` deciding
 * a bare number's spelling. Null when the form has no negative.
 */
export function signed(
	{ css, form }: StepReading,
	negative: boolean,
	rule?: NumberSign,
): string | null {
	if (!negative) return css;
	switch (form) {
		case "calc":
			return negated(css);
		case "number":
			return rule === "sign" ? `-${css}` : negated(css);
		case "prefix":
			return `-${css}`;
		case "value":
			return String(-Number(css));
		case "spacing":
			return factored(css, NEGATIVE_STEP);
		case "refuse":
			return null;
	}
}

/** The factor a negative spacing step is multiplied by ({@link spacingMultiple}). */
export const NEGATIVE_STEP = "-1";

/**
 * A number of spacing steps (`4`, `1.5`, `1_5`) as CSS, or null for anything
 * that is not one: `calc(4 * var(--spacing))`, the one spelling of a spacing
 * multiple, for every family that writes one. The step grammar is the decimal
 * one: `Infinity` and `1e2` are not steps. Zero is `0px`, whatever multiplies
 * it.
 *
 * `factor` multiplies the step inside the same `calc()`: {@link NEGATIVE_STEP}
 * for a negative class, a radius's corner-shape scale (utilities/borders.ts).
 * Written into the one `calc()` rather than wrapped by `negated`: the spacing
 * step is the most emitted value there is, and `calc(4 * var(--spacing) * -1)`
 * is what every negative margin in the wild already reads as.
 */
export function spacingMultiple(value: string, factor?: string): string | null {
	if (!DECIMAL_RE.test(value)) return null;
	const normalized = normalizeDecimalToken(value);
	const num = Number(normalized);
	if (!Number.isFinite(num) || num < 0) return null;
	if (num === 0) return "0px";
	const steps = `calc(${normalized} * var(--spacing))`;
	return factor === undefined ? steps : factored(steps, factor);
}

/** A {@link spacingMultiple} multiplied by `factor` inside its own `calc()`;
 *  zero stays `0px`, whatever multiplies it. */
function factored(multiple: string, factor: string): string {
	return multiple === "0px" ? multiple : `${multiple.slice(0, -")".length)} * ${factor})`;
}

/**
 * A step on the spacing scale, unsigned: `px`, which takes a leading `-`, or a
 * {@link spacingMultiple}, which takes its sign as a factor ({@link signed}).
 */
export function spacingLookup(value: string): StepReading | null {
	if (value === "px") return { css: "1px", form: "prefix" };
	const css = spacingMultiple(value);
	return css === null ? null : { css, form: "spacing" };
}

/**
 * The fractions worth precomputing — Tailwind's own enumerated set, redundant
 * spellings (`2/4`, `3/6`) included, because a class someone writes has to
 * resolve whether or not it reduces.
 *
 * This is a lookup table, not the grammar. `fractionValue` below is the
 * grammar, and it falls through to a `calc()` for anything not listed: the
 * fraction space is infinite and Tailwind accepts all of it, so a table on its
 * own silently rejected `w-7/9`. The listed values are kept precomputed because
 * `50%` is both shorter and easier to read than `calc(1 / 2 * 100%)`.
 */
export const FRACTIONAL: Readonly<Record<string, string>> = Object.freeze({
	"1/2": "50%",
	"1/3": "33.333333%",
	"2/3": "66.666667%",
	"1/4": "25%",
	"2/4": "50%",
	"3/4": "75%",
	"1/5": "20%",
	"2/5": "40%",
	"3/5": "60%",
	"4/5": "80%",
	"1/6": "16.666667%",
	"2/6": "33.333333%",
	"3/6": "50%",
	"4/6": "66.666667%",
	"5/6": "83.333333%",
	"1/12": "8.333333%",
	"2/12": "16.666667%",
	"3/12": "25%",
	"4/12": "33.333333%",
	"5/12": "41.666667%",
	"6/12": "50%",
	"7/12": "58.333333%",
	"8/12": "66.666667%",
	"9/12": "75%",
	"10/12": "83.333333%",
	"11/12": "91.666667%",
});

/**
 * A fraction as a percentage of the element's own size, or null when the name
 * is not a fraction at all.
 *
 * Table first for the common set, then the general case. Every
 * percentage-valued family routes through here, so `w-1/3`, `translate-x-1/3`,
 * `basis-1/3` and `inset-1/3` write one percentage for a third, and all of them
 * take the fractions Tailwind takes, `7/9` included.
 *
 * Read unsigned: under a `-` ({@link signed}), a precomputed percentage writes
 * its sign and a `calc()` is multiplied, because a `calc()` cannot take a
 * leading minus.
 */
export function fractionValue(name: string): StepReading | null {
	if (Object.hasOwn(FRACTIONAL, name)) return { css: FRACTIONAL[name], form: "prefix" };
	const slash = name.indexOf("/");
	if (slash === -1) return null;
	const numerator = name.slice(0, slash);
	const denominator = name.slice(slash + 1);
	// Integers only: `1.5/3` and `-1/3` are not fractions Tailwind accepts, and
	// Number() would happily take them.
	if (!INTEGER_RE.test(numerator) || !INTEGER_RE.test(denominator)) return null;
	if (Number(denominator) === 0) return null;
	return { css: `calc(${numerator} / ${denominator} * 100%)`, form: "calc" };
}

// ---------------------------------------------------------------------------
// CSS keywords
// ---------------------------------------------------------------------------

/** The nine positions a `bg-*`, `object-*`, `origin-*` or `mask-*` class names,
 *  and the value each writes (top and bottom first, as v4 spells a corner). */
export const POSITIONS: Readonly<Record<string, string>> = Object.freeze({
	"top-left": "top left",
	top: "top",
	"top-right": "top right",
	left: "left",
	center: "center",
	right: "right",
	"bottom-left": "bottom left",
	bottom: "bottom",
	"bottom-right": "bottom right",
});

/** The `border-style` keywords a border and a divider take. */
export const BORDER_STYLES: readonly string[] = Object.freeze([
	"solid",
	"dashed",
	"dotted",
	"double",
	"hidden",
	"none",
]);

/** The `background-repeat` and `mask-repeat` values, by the name a class spells. */
export const REPEATS: Readonly<Record<string, string>> = Object.freeze({
	repeat: "repeat",
	"no-repeat": "no-repeat",
	"repeat-x": "repeat-x",
	"repeat-y": "repeat-y",
	"repeat-round": "round",
	"repeat-space": "space",
});

/** The sixteen `<blend-mode>` keywords `background-blend-mode` and `mix-blend-mode` share. */
export const BLEND_MODES: readonly string[] = Object.freeze([
	"normal",
	"multiply",
	"screen",
	"overlay",
	"darken",
	"lighten",
	"color-dodge",
	"color-burn",
	"hard-light",
	"soft-light",
	"difference",
	"exclusion",
	"hue",
	"saturation",
	"color",
	"luminosity",
]);

/** A `<box>` keyword by its first word: `border` is `border-box`. */
type BoxName = "border" | "padding" | "content" | "fill" | "stroke" | "view";

/** The `<box>` keywords a class names, in the order `names` lists them. */
export function boxes(...names: readonly BoxName[]): Record<string, string> {
	return Object.fromEntries(names.map((name) => [name, `${name}-box`]));
}
