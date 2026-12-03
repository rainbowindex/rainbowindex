/**
 * Value ladders: the steps a functional root tries, in one fixed order, to turn
 * its value into CSS.
 *
 * About a hundred roots read a value the same way — a theme scale, then named
 * keywords, then a bare integer with a unit, a decimal, a fraction, a spacing
 * step, and last a bracket — with the sign written in wherever the root
 * negates. A ladder is one row naming the steps its root takes, read by
 * {@link readLadder}, and the enumeration reads the same row to know what to
 * offer ({@link specOf}). So `opacity`, `duration`, `delay`, `ease` and `zoom`
 * differ only in property, scale and unit, the eight enter/exit amounts only
 * in slot and formatter, and the six spacing families only in their sides and
 * which of `auto` and `full` they take.
 *
 * The order is fixed where two steps could both read a value: a theme token
 * first, so a project's `@z { auto: 5 }` replaces the keyword, and a keyword
 * before a number, so `min-w-0` reads its keyword rather than the spacing
 * scale. The other steps read disjoint spellings — a bracket is never a
 * number — so their order is only the reading order.
 *
 * Differences the rows make visible, kept as they are: `animate-duration-*`
 * reads no `@duration` token while `duration-*` does, `animate-ease-*` takes no
 * bracket while `ease-*` does, and `delay-*` reads no scale at all — there is
 * no `@delay`.
 *
 * What reads no ladder, because its order is not this one: the radius reads
 * `@rounded`, which is no flat scale (theme/scales.ts), so no `scale` step can
 * name it; `blur-*` writes its token and its bracket as `blur(…)` into a filter
 * slot, and its reset clears the slot rather than writing a value; `animate-*`
 * writes a theme name as a reference to its keyframes, not as a scale's value;
 * `slide-*` takes its sign from the side it slides from, not from the class;
 * and the gradient angles and stops read a value with its `/modifier`, or a
 * colour before a position. A spelling one family alone reads is that family's
 * `read`.
 */

import { BARE_SCALE_KEY, FLAT_SCALES } from "../theme/scales.js";
import { DECIMAL_RE, INTEGER_RE } from "../vocabulary/value-types.js";
import type { OwnValueName } from "../vocabulary/own-value.js";
import { ownCSS, type UtilityContext, type UtilityResolver } from "./context.js";
import { type Lands, land } from "./result.js";
import type { RowValues, ValueSpaceKind, ValueSpaceSpec } from "./value-space.js";
import {
	fractionValue,
	type NumberSign,
	normalizeDecimalToken,
	type StepReading,
	signed,
	spacingLookup,
} from "./values.js";
import type { FlatScaleKind } from "./value-space.js";

/** A bare integer's reading: a unit appended to the digits, or a function of
 *  them that writes a number, which the sign negates as a number (`zoom-in-50`
 *  is `0.5`, and `-zoom-in-50` is `-0.5`, not `calc(0.5 * -1)`). */
type IntStep = string | ((digits: string) => string | null);

/**
 * An integer read as the percentage it is and written as the fraction:
 * `fade-in-50` is `0.5` (`-zoom-in-50` is `-0.5` where the root negates), and
 * nothing past `max`.
 */
export function percentAsFraction(max = Number.POSITIVE_INFINITY): IntStep {
	return (digits) => {
		const percent = Number(digits);
		return percent > max ? null : String(percent / 100);
	};
}

/**
 * The steps a value is read by, without the property they land in — what a
 * resolver that writes its own declarations reads through {@link readLadder} —
 * and what the enumeration offers beside them, stated here so a root's value
 * space is registered once, beside the steps that read it: the kinds it is
 * offered in place of what the steps say ({@link specOf}), the samples of an
 * open space, and the names it answers whole (roots/types.ts, `RowValues`).
 */
export interface ValueSteps extends Pick<RowValues, "kinds" | "samples" | "whole"> {
	/** A theme scale, read first: a project's token replaces every built-in
	 *  reading of its name. Named by its directive (`z` is `@z`). */
	readonly scale?: FlatScaleKind;
	/** Named values and their CSS. None of them negates: `-m-auto` is nothing. */
	readonly keywords?: Readonly<Record<string, string>>;
	/** Named values that negate like a length, written with a leading `-`:
	 *  `full` is `100%`, and `-m-full` is `-100%`. */
	readonly negatable?: Readonly<Record<string, string>>;
	/** A bare integer. */
	readonly int?: IntStep;
	/** A spelling one family alone reads (`aspect-16/9`, `outline-offset--2`): its
	 *  CSS, or null. Signed as a bare number is, by {@link ValueSteps.negate}. */
	readonly read?: (value: string) => string | null;
	/** A bare decimal (`1.5`, or `1_5` where a dot cannot be written), with this
	 *  unit appended to its normalized form. */
	readonly decimal?: string;
	/** A fraction of the element's own size (`1/3`). */
	readonly fraction?: true;
	/** A step on the spacing scale (`4`, `px`). */
	readonly spacing?: true;
	/**
	 * A bracket value (`[3px]`, `(--x)`). Every ladder reads one unless it says
	 * `false`, which is a keyword-only family. A function rewrites the value
	 * (`col-span-[3]` is `span 3 / span 3`).
	 */
	readonly arbitrary?: false | ((value: string) => string);
	/**
	 * Whether a leading `-` negates the root, and how a negative class writes its
	 * value: every step wrapped in `calc(v * -1)`, or, for `sign`, a bare number
	 * with a leading `-` (`-z-10` is `-10`). Absent, the root has no negative. A
	 * keyword never negates.
	 */
	readonly negate?: NumberSign;
}

export interface Ladder extends ValueSteps {
	/** Where the value lands: one property, or a builder for a family that
	 *  writes several declarations around it. */
	readonly property: Lands;
}

/**
 * The CSS a ladder reads `value` as, or null when no step does — a bracket
 * only when it is `own`, where the root's colour takes the others ({@link
 * ladder}). `negative` is the class's sign, which the dispatch has already
 * admitted for the root.
 *
 * Each step reads the value unsigned and says how its spelling is signed
 * (`SignForm`, utilities/values.ts), and the sign is applied once, at the end,
 * for every step: a hook such as `read` or an `int` function never sees it.
 */
export function readLadder(
	steps: ValueSteps,
	ctx: UtilityContext,
	own?: OwnValueName,
): string | null {
	const reading = readStep(steps, ctx, own);
	return reading === null ? null : signed(reading, ctx.negative, steps.negate);
}

/** The first step of `steps` that reads the class's value, unsigned. */
function readStep(
	steps: ValueSteps,
	ctx: UtilityContext,
	own: OwnValueName | undefined,
): StepReading | null {
	const { value, theme } = ctx;
	if (steps.scale !== undefined) {
		const scale = theme[FLAT_SCALES[steps.scale].field];
		if (Object.hasOwn(scale, value)) return { css: scale[value], form: "calc" };
	}
	if (steps.keywords !== undefined && Object.hasOwn(steps.keywords, value)) {
		return { css: steps.keywords[value], form: "refuse" };
	}
	if (steps.negatable !== undefined && Object.hasOwn(steps.negatable, value)) {
		return { css: steps.negatable[value], form: "prefix" };
	}
	if (steps.int !== undefined && INTEGER_RE.test(value)) {
		if (typeof steps.int === "string") return { css: `${value}${steps.int}`, form: "number" };
		const css = steps.int(value);
		return css === null ? null : { css, form: "value" };
	}
	if (steps.read !== undefined) {
		const css = steps.read(value);
		if (css !== null) return { css, form: "number" };
	}
	if (steps.decimal !== undefined && DECIMAL_RE.test(value)) {
		return { css: `${normalizeDecimalToken(value)}${steps.decimal}`, form: "number" };
	}
	if (steps.fraction) {
		const fraction = fractionValue(value);
		if (fraction !== null) return fraction;
	}
	if (steps.spacing) {
		const spacing = spacingLookup(value);
		if (spacing !== null) return spacing;
	}
	// A bracket takes no `/modifier`: `border-[3px]/20` is no width.
	if (steps.arbitrary === false || ctx.modifier !== null || ctx.parts === null) return null;
	const arbitrary = own === undefined ? ctx.css : ownCSS(ctx, own);
	if (arbitrary === null) return null;
	const css = steps.arbitrary === undefined ? arbitrary : steps.arbitrary(arbitrary);
	return { css, form: "calc" };
}

/**
 * The entry a class names in a theme scale: {@link BARE_SCALE_KEY} for the bare
 * root (`rounded`, `blur`, `shadow`, `shadow/20`), else `name` — the value, or,
 * for a family that reads a `/modifier` past its token (`shadow-md/20`), the
 * value without it. Null when the scale holds no such entry.
 *
 * The one reading of the bare root against a scale: resolution asks it, and the
 * enumeration offers the bare class for exactly the scales that hold the key
 * (utilities/enumerate.ts). A ladder's `scale` step reads by value alone, since
 * no ladder root has a bare form.
 */
export function readScale<T>(
	scale: Readonly<Record<string, T>>,
	ctx: UtilityContext,
	name: string = ctx.value,
): T | null {
	const key = ctx.bare ? BARE_SCALE_KEY : name;
	return Object.hasOwn(scale, key) ? scale[key] : null;
}

/**
 * The ladder as a resolver: its reading of the class's value, written into its
 * property. `own` is, on a root the ladder shares with a colour, the family's
 * own value (vocabulary/own-value.ts): a bracket is this ladder's only when it
 * is that, and every other one is the colour's — `border-[3px]` is a width,
 * `border-[red]` is not this ladder's. The root's row says it, with its colour
 * (roots/types.ts, `ColorTarget`), which reads the same value.
 */
export function ladder(row: Ladder, own?: OwnValueName): UtilityResolver {
	return (ctx) => {
		const css = readLadder(row, ctx, own);
		return css === null ? null : land(row.property, css);
	};
}

/**
 * The names a ladder reads by name rather than as a value: its keywords, then
 * the ones that negate. Each is a whole class with its root (`w-full`,
 * `m-auto`), which the enumeration offers ({@link specOf}) and the parser
 * keeps whole (utilities/roots/types.ts), both read off this one list.
 */
export function ladderKeywords(steps: ValueSteps): string[] {
	return [...Object.keys(steps.keywords ?? {}), ...Object.keys(steps.negatable ?? {})];
}

/**
 * The value space a ladder's steps state, for the enumeration: the kinds it
 * says it is offered ({@link ValueSteps.kinds}), else what its steps read — the
 * scale by name, an integer or a decimal as the integers, a spacing step as the
 * spacing samples, a fraction as the fractions — and every keyword by name.
 *
 * Read off the row rather than written beside it, so a step a ladder gains is a
 * value the enumeration offers, with no second list to keep in step. A ladder
 * whose integers are a percentage, a duration, or a sampled open space says
 * what it offers itself, beside its steps.
 */
export function specOf(steps: ValueSteps): ValueSpaceSpec {
	const keywords = ladderKeywords(steps);
	const kinds = steps.kinds ?? derivedKinds(steps);
	return keywords.length === 0 ? { kinds: [...kinds] } : { kinds: [...kinds], keywords };
}

/** The kinds a ladder's steps read, each once, in step order. */
function derivedKinds(steps: ValueSteps): ValueSpaceKind[] {
	const kinds = new Set<ValueSpaceKind>();
	if (steps.scale !== undefined) kinds.add(steps.scale);
	if (steps.int !== undefined || steps.decimal !== undefined) kinds.add("int");
	if (steps.spacing) kinds.add("spacing");
	if (steps.fraction) kinds.add("fraction");
	return [...kinds];
}
