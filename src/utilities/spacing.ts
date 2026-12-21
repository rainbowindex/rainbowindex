/**
 * Spacing utilities — padding, margin, gap, space-between, inset, scroll
 * margin and padding, and their fluid forms. Every directional root writes the
 * logical property its side names (utilities/sides.ts), which the
 * merge's claims are generated from too.
 *
 * Each family is a ladder (utilities/ladder.ts) over the spacing scale, and the
 * families differ only in the named values their property accepts: `auto` on
 * margin and inset, `full` (100%) wherever a percentage is legal, a fraction on
 * inset alone.
 */

import { readDimension, readNumber } from "../css/numbers.js";
import { diagnostic } from "../diagnostics.js";
import {
	GAP_MAP,
	INSET_MAP,
	MARGIN_MAP,
	PADDING_MAP,
	SCROLL_MARGIN_MAP,
	SCROLL_PADDING_MAP,
} from "./sides.js";
import { fluidProperty } from "../theme/fluid.js";
import { DECIMAL_RE } from "../vocabulary/value-types.js";
import {
	type Endpoint,
	type FluidRamp,
	fluidRamp,
	spacingMultiplier,
	rampClamp,
	rampInterpolation,
	remOf,
} from "./fluid.js";
import { BETWEEN_REVERSE, type BetweenAxis, betweenChildren, reverseReading } from "./between.js";
import type { UtilityContext, UtilityResolver } from "./context.js";
import { slashValue } from "../vocabulary/rule-text.js";
import { multi, onEach, type UtilityResult } from "./result.js";
import { type Ladder, ladder, type ValueSteps } from "./ladder.js";
import type { Family, RootRow } from "./roots/types.js";
import { negated, normalizeDecimalToken } from "./values.js";
import { spacingSteps } from "../theme/tokens/names.js";

// ---------------------------------------------------------------------------
// Families
// ---------------------------------------------------------------------------

// The named values a spacing family takes besides its scale, each offered only
// where the family's property accepts it, so a class never compiles to a
// declaration the browser drops. `auto` has no negative; `full` negates like any
// length.

/** Scroll margin: `scroll-margin` takes lengths only — no percentage, no `auto`. */
const LENGTH: ValueSteps = { spacing: true };
/** Padding, gap, space between and scroll padding: no `auto`. */
const LENGTH_PERCENTAGE: ValueSteps = { negatable: { full: "100%" }, spacing: true };
/** Margin: a length, a percentage, or `auto`. */
const LENGTH_PERCENTAGE_AUTO: ValueSteps = { keywords: { auto: "auto" }, ...LENGTH_PERCENTAGE };
/** Inset: margin's values, and a fraction of the containing block (`inset-1/2`)
 *  — the one spacing family a fraction is legal on. */
const INSET: ValueSteps = { ...LENGTH_PERCENTAGE_AUTO, fraction: true };

/** `steps` on a family whose roots a leading `-` negates (`-m-4`). */
const withSign = (steps: ValueSteps): ValueSteps => ({ ...steps, negate: "calc" });

/**
 * RI-1018 for `full` where it is almost never meant: a percentage padding,
 * margin, gap or space is a share of the containing block's width, not of the
 * element. Inset's is not one of them — `top-full` is the dropdown idiom, and a
 * Tailwind class.
 */
function warnFull(ctx: UtilityContext): void {
	const cls = `${ctx.negative ? "-" : ""}${ctx.name}`;
	ctx.report.report(
		diagnostic(
			"RI-1018",
			`"${cls}" resolves to 100% of the containing block's width, which is rarely what you want. If it is, use an arbitrary value such as "${cls.slice(0, -"full".length)}[100%]".`,
		),
	);
}

/** The ladder `steps` as a resolver that raises RI-1018 on the `full` it resolves ({@link warnFull}). */
function warnedOnFull(steps: Ladder): UtilityResolver {
	const read = ladder(steps);
	return (ctx) => {
		const result = read(ctx);
		if (result !== null && ctx.value === "full") warnFull(ctx);
		return result;
	};
}

/**
 * A row reading `steps` on `root`, after the readings `before` lists, through a
 * reader that raises RI-1018 where `warnsOnFull` says the family's `full` is
 * suspect. The row states the steps as its value space.
 */
function spacingRow(
	root: string,
	steps: Ladder,
	warnsOnFull: boolean,
	extra: Pick<RootRow, "whole"> & { readonly before?: RootRow["resolvers"] } = {},
): RootRow {
	const { before = [], whole } = extra;
	const read = warnsOnFull ? warnedOnFull(steps) : ladder(steps);
	return { roots: [root], resolvers: [...before, read], space: steps, whole };
}

/** One spacing family: its roots, what they read, and which have a fluid form. */
interface SpacingFamily {
	/** Each root, and the sides it writes (utilities/sides.ts). */
	readonly sides: Readonly<Record<string, readonly string[]>>;
	/** What every root reads, its sign included. */
	readonly steps: ValueSteps;
	/** Whether its `full` raises RI-1018 ({@link warnFull}). */
	readonly warnsOnFull: boolean;
	/** The roots with a `<root>-fluid` form, which writes the root's sides and
	 *  negates as the root does. */
	readonly fluid: readonly string[];
}

/**
 * The logical inset aliases have no fluid form: `inset-s-fluid-4` has never
 * been a class, and registering it would make it one.
 */
const INSET_FLUID: readonly string[] = Object.keys(INSET_MAP).filter(
	(root) => !["inset-s", "inset-e", "inset-bs", "inset-be"].includes(root),
);

/** Every spacing family but the two space-between axes, in registration order. */
const SPACING_FAMILIES: readonly SpacingFamily[] = [
	{
		sides: PADDING_MAP,
		steps: LENGTH_PERCENTAGE,
		warnsOnFull: true,
		fluid: Object.keys(PADDING_MAP),
	},
	{
		sides: MARGIN_MAP,
		steps: withSign(LENGTH_PERCENTAGE_AUTO),
		warnsOnFull: true,
		fluid: Object.keys(MARGIN_MAP),
	},
	{ sides: GAP_MAP, steps: LENGTH_PERCENTAGE, warnsOnFull: true, fluid: Object.keys(GAP_MAP) },
	{ sides: INSET_MAP, steps: withSign(INSET), warnsOnFull: false, fluid: INSET_FLUID },
	{ sides: SCROLL_MARGIN_MAP, steps: withSign(LENGTH), warnsOnFull: false, fluid: [] },
	{ sides: SCROLL_PADDING_MAP, steps: LENGTH_PERCENTAGE, warnsOnFull: true, fluid: [] },
];

/** A family's rows: each root read by the family's steps, written into its sides. */
function familyRows({ sides, steps, warnsOnFull }: SpacingFamily): RootRow[] {
	return Object.entries(sides).map(([root, properties]) =>
		spacingRow(
			root,
			{ ...steps, property: (value: string) => onEach(properties, value) },
			warnsOnFull,
		),
	);
}

/** A family's `<root>-fluid` rows, each bound to its root's sides. */
function fluidRows({ sides, steps, fluid }: SpacingFamily): RootRow[] {
	return fluid.map((root) => ({
		roots: [`${root}-fluid`],
		resolvers: [fluidSpacingOn(sides[root])],
		kinds: ["spacing"],
		negates: steps.negate !== undefined,
	}));
}

/**
 * `space-x-*` / `space-y-*`, each axis bound to the margins it puts between
 * children — its start and end side, every child except the last weighted by
 * `--ri-space-{x,y}-reverse` (0 normally, 1 when `*-reverse` is set;
 * `betweenChildren`, as divide-x/y). The reverse flag is read first, and is a
 * whole name with a claim row of its own, where the scale's keywords are the
 * root's. `auto` is disallowed — `margin: auto` on every sibling is almost
 * certainly a mistake.
 */
function spaceBetween(axis: BetweenAxis, [start]: readonly string[], [end]: readonly string[]) {
	const steps: Ladder = {
		...withSign(LENGTH_PERCENTAGE),
		property: (amount: string) => betweenChildren("space", axis, [start, end], amount),
	};
	return spacingRow(`space-${axis}`, steps, true, {
		before: [reverseReading("space", axis)],
		whole: [BETWEEN_REVERSE],
	});
}

// ---------------------------------------------------------------------------
// Fluid Spacing — `X-fluid-{n}` reuses the base direction maps above, so the
// fluid family can never drift from the plain one.
// ---------------------------------------------------------------------------

/**
 * A spacing step as a number of steps, or null. The step is the scale's own
 * grammar ({@link DECIMAL_RE}), as it is for `p-4`: read with a bare `Number()`,
 * `p-fluid-Infinity` would compile to `clamp(Infinityrem, …)` and `p-fluid-1e2`
 * to a hundred steps.
 */
function fluidSteps(val: string): number | null {
	return DECIMAL_RE.test(val) ? Number(normalizeDecimalToken(val)) : null;
}

/**
 * How a number of spacing steps becomes one end of a ramp, or null while the
 * base is no positive length. A base written in rem gives an exact rem length,
 * which the ramp computes with. A base in any other unit, `px`, `em` or `%`,
 * cannot be read as rem, so a step is CSS arithmetic on `--spacing` instead,
 * right in whatever unit the base is written in: read as rem multiples, a
 * `4px` base would ramp in `4rem` steps, with nothing said.
 */
function stepEndpoint(base: string): ((steps: number) => Endpoint) | null {
	const dimension = readDimension(base);
	const rem =
		dimension === null ? readNumber(base) : dimension.unit === "rem" ? dimension.value : null;
	if (rem !== null) return rem > 0 ? (steps) => ({ rem: remOf(steps * rem) }) : null;
	if (dimension === null || dimension.value <= 0) return null;
	return (steps) => ({ css: spacingSteps(steps) });
}

/**
 * One fluid value from its class value: a step that ramps up to its multiple
 * (`4`), a value known only at run time that does the same in CSS arithmetic
 * (`[10px]`, `(--x)`), or a pair of ends (`4/8`, `4/[2rem]`), either of which
 * may be known only at run time. A step is read on the theme's spacing base
 * (`stepEndpoint`), so a form that reads one needs that base to be a positive
 * length.
 */
function fluidSpacing(ctx: UtilityContext, ramp: FluidRamp): string | null {
	const step = stepEndpoint(ctx.theme.spacing.base);
	// `a/b` picks both endpoints; a bare value keeps the multiplier ramp.
	if (ctx.modifier !== null) {
		if (step === null) return null;
		const start = fluidEndpoint(ctx.base, step);
		const end = fluidEndpoint(ctx.modifier, step);
		return start === null || end === null ? null : rampClamp(ramp, start, end);
	}
	const multiplier = spacingMultiplier(ctx.theme);
	if (multiplier <= 1) return null;
	const arbitrary = ctx.css;
	if (arbitrary !== null) {
		// The multiplier is the only static input, so the ends are CSS arithmetic
		// on the value: from it, up to it × multiplier. A non-positive value
		// makes the lower end the larger, which clamp() resolves to the lower —
		// degenerate but bounded, never invalid CSS, so it is not refused here.
		const diff = `calc(${arbitrary} * ${multiplier - 1})`;
		return `clamp(${arbitrary}, ${rampInterpolation(ramp, arbitrary, diff)}, calc(${arbitrary} * ${multiplier}))`;
	}
	const steps = fluidSteps(ctx.value);
	if (steps === null || steps <= 0 || step === null) return null;
	return rampClamp(ramp, step(steps), step(steps * multiplier));
}

/**
 * One end of a pair: a spacing step through `step`, or an arbitrary `[…]` /
 * `(--var)` value to a CSS expression. Zero is a legal end.
 *
 * Neither end of a pair is a bracket the parser read — the value is `4/[2rem]`,
 * not a bracket — so a bracket here is read the way a modifier's is, refused
 * whole when sanitizing would change it.
 */
function fluidEndpoint(raw: string, step: (steps: number) => Endpoint): Endpoint | null {
	const arbitrary = slashValue(raw);
	if (arbitrary !== null) return { css: arbitrary };
	const steps = fluidSteps(raw);
	return steps === null ? null : step(steps);
}

/** `fluid-<name>` — point every fluid ramp on the element (and, through
 *  custom-property inheritance, its descendants) at a named @fluid range. */
function resolveFluidScope({ value: name, theme, report }: UtilityContext): UtilityResult | null {
	if (name.length === 0) return null;
	if (!Object.hasOwn(theme.fluidRanges, name)) {
		report.report(
			diagnostic(
				"RI-1503",
				`fluid-${name}: no @fluid range named "${name}". Define one with @fluid ${name} { min: …; max: …; }.`,
			),
		);
		return null;
	}
	return multi(
		[fluidProperty("scope", "min"), `var(${fluidProperty(name, "min")})`],
		[fluidProperty("scope", "max"), `var(${fluidProperty(name, "max")})`],
	);
}

/**
 * `p-fluid-4`, `m-fluid-4/8`, `gap-fluid-(--x)`: one `<root>-fluid` root,
 * bound to its base root's sides — read off the same maps the plain families
 * read, so a fluid form cannot be registered without sides or write sides no
 * root reaches — with a clamp() that ramps between the value and its fluid
 * maximum.
 */
function fluidSpacingOn(sides: readonly string[]): UtilityResolver {
	return (ctx) => {
		const ramp = fluidRamp(ctx.theme, "spacing");
		const clampValue = ramp === null ? null : fluidSpacing(ctx, ramp);
		if (clampValue === null) return null;
		return onEach(sides, ctx.negative ? negated(clampValue) : clampValue);
	};
}

/**
 * The spacing roots: every side of padding, margin, gap, inset and scroll
 * margin and padding (utilities/sides.ts), the space-between axes, the
 * `fluid-<name>` scope, and the fluid forms, a row per root: a fluid margin
 * negates as a margin does.
 */
export const SPACING: Family = {
	rows: [
		...SPACING_FAMILIES.flatMap(familyRows),
		spaceBetween("x", MARGIN_MAP.ms, MARGIN_MAP.me),
		spaceBetween("y", MARGIN_MAP.mbs, MARGIN_MAP.mbe),
		// Fluid range scope classes — fluid-<name> from @fluid named ranges.
		{ roots: ["fluid"], resolvers: [resolveFluidScope], kinds: ["fluid-range"] },
		...SPACING_FAMILIES.flatMap(fluidRows),
	],
};
