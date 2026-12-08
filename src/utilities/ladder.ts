/**
 * Value ladders: the steps a functional root tries, in one fixed order, to turn
 * its value into CSS.
 *
 * About a hundred roots read a value the same way — a theme scale, then named
 * keywords, then a bare integer with a unit, a decimal, a fraction, a spacing
 * step, and last a bracket — with the sign written in wherever the root
 * negates. A ladder is one row naming the steps its root takes, read by
 * {@link readLadder}; the root's registration row reads the same steps to know
 * what the enumeration offers. So `opacity`, `duration`, `delay`, `ease` and `zoom`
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
 * `@rounded`, which is no flat scale, so no `scale` step can
 * name it; `blur-*` writes its token and its bracket as `blur(…)` into a filter
 * slot, and its reset clears the slot rather than writing a value; `animate-*`
 * writes a theme name as a reference to its keyframes, not as a scale's value;
 * `slide-*` takes its sign from the side it slides from, not from the class;
 * and the gradient angles and stops read a value with its `/modifier`, or a
 * colour before a position. A spelling one family alone reads is that family's
 * `read`.
 */

import { scaleRecord } from "../theme/scales.js";
import { DECIMAL_RE, INTEGER_RE } from "../vocabulary/value-types.js";
import type { OwnValue } from "../vocabulary/own-value.js";
import { type Lands, land } from "./build.js";
import { ownCSS, type UtilityContext, type UtilityResolver } from "./context.js";
import type { FlatScaleKind, SpaceFields } from "./value-space.js";
import {
	fractionValue,
	normalizeDecimalToken,
	type NumberSign,
	type SignForm,
	type StepReading,
	signed,
	spacingLookup,
} from "./values.js";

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
 * and what the enumeration offers beside them ({@link SpaceFields}), stated
 * here so a root's value space is registered once, beside the steps that read
 * it.
 */
export interface ValueSteps extends SpaceFields {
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
 * ({@link SignForm}), and the sign is applied once, at the end, for every step:
 * a hook such as `read` or an `int` function never sees it.
 */
export function readLadder(steps: ValueSteps, ctx: UtilityContext, own?: OwnValue): string | null {
	const reading = readStep(steps, ctx, own);
	return reading === null ? null : signed(reading, ctx.negative);
}

/**
 * How a bare number a ladder reads is written under a `-`: with a leading `-`
 * where the ladder says `sign` (`-z-10` is `-10`), multiplied otherwise.
 */
function numberForm(rule: NumberSign | undefined): SignForm {
	return rule === "sign" ? "prefix" : "calc";
}

/** The first step of `steps` that reads the class's value, unsigned. */
function readStep(
	steps: ValueSteps,
	ctx: UtilityContext,
	own: OwnValue | undefined,
): StepReading | null {
	const { value, theme } = ctx;
	if (steps.scale !== undefined) {
		const scale = scaleRecord(theme, steps.scale);
		if (Object.hasOwn(scale, value)) return { css: scale[value], form: "calc" };
	}
	if (steps.keywords !== undefined && Object.hasOwn(steps.keywords, value)) {
		return { css: steps.keywords[value], form: "refuse" };
	}
	if (steps.negatable !== undefined && Object.hasOwn(steps.negatable, value)) {
		return { css: steps.negatable[value], form: "prefix" };
	}
	if (steps.int !== undefined && INTEGER_RE.test(value)) {
		if (typeof steps.int === "string") {
			return { css: `${value}${steps.int}`, form: numberForm(steps.negate) };
		}
		const css = steps.int(value);
		return css === null ? null : { css, form: "value" };
	}
	if (steps.read !== undefined) {
		const css = steps.read(value);
		if (css !== null) return { css, form: numberForm(steps.negate) };
	}
	if (steps.decimal !== undefined && DECIMAL_RE.test(value)) {
		const css = `${normalizeDecimalToken(value)}${steps.decimal}`;
		return { css, form: numberForm(steps.negate) };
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
 * The ladder as a resolver: its reading of the class's value, written into its
 * property. `own` is, on a root the ladder shares with a colour, the family's
 * own value (vocabulary/own-value.ts): a bracket is this ladder's only when it
 * is that, and every other one is the colour's — `border-[3px]` is a width,
 * `border-[red]` is not this ladder's. The root's row says it, with its colour,
 * which reads the same value.
 */
export function ladder(row: Ladder, own?: OwnValue): UtilityResolver {
	return (ctx) => {
		const css = readLadder(row, ctx, own);
		return css === null ? null : land(row.property, css);
	};
}
