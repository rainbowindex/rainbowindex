/**
 * `@fluid`: the viewport range the fluid utilities interpolate across.
 *
 * ```
 * @fluid { min: 20rem; max: 80rem; unit: vw; }
 * @fluid text { min: 24rem; }            — the text family's own range
 * @fluid spacing { multiplier: 2.5; }    — the spacing family's, with its multiplier
 * @fluid compact { min: 20rem; max: 48rem; }  — a named range: `fluid-compact`
 * ```
 *
 * Three bodies, three schemas: the base and the spacing family take every
 * option, the text family everything but `multiplier`, and a named range only
 * its bounds. An option a body does not take is reported under the code that
 * has always named it — `unit` on a range is RI-1039, `multiplier` off the
 * spacing family is RI-1026 — by the schema, rather than by a second pass
 * over what a permissive schema let through.
 */

import { readNumber } from "../css/numbers.js";
import { diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import {
	FLUID_UNITS,
	type FluidConfig,
	type FluidRange,
	type FluidUnit,
	parseRemValue,
} from "../theme/fluid.js";
import type { WritableTheme } from "../theme/resolved-theme.js";
import { type ScannedEntry as Entry, FLAT_ENTRIES } from "./entries/scan.js";
import type { DirectiveVariant, ReportAbout, ResolveContext } from "./foundation.js";
import { anyValue, listed, type OptionSchema, oneOf, option, readBodyOptions } from "./options.js";
import { type BodyReport, checkName } from "./report.js";

/** A unit the ramp can be written in. */
const aUnit = oneOf<FluidUnit>(...FLUID_UNITS);

/** A spacing multiplier: a number above 1. */
const aMultiplier = (value: string): number | undefined => {
	const n = readNumber(value);
	return n !== null && n > 1 ? n : undefined;
};

/**
 * The two bounds every body takes: each checked where it is written (RI-1022,
 * RI-1023), the range they make once every block is in (RI-1024).
 */
interface FluidBounds {
	min?: string;
	max?: string;
}

// The options of the `@fluid` bodies. `about` in their messages is the
// directive as the author wrote it — `@fluid text`, `@fluid compact` — so each
// names the body the option was found in.

const bound = option(anyValue);

const unit = option(aUnit, (_key, value, about) =>
	diagnostic(
		"RI-1025",
		`Invalid ${about} unit "${value}". Use ${FLUID_UNITS.slice(0, -1).join(", ")} or ${FLUID_UNITS.at(-1)}.`,
	),
);

const multiplier = option(aMultiplier, (_key, value, about) =>
	diagnostic("RI-1026", `Invalid ${about} multiplier "${value}". Use a number greater than 1.`),
);

/**
 * What every `@fluid` body says of a key it does not take: the unit and the
 * multiplier each say where they belong, and any other key is unknown.
 *
 * @param options The options of the body, which the unknown key's message lists.
 */
function fluidSchema<O extends object>(options: OptionSchema<O>["options"]): OptionSchema<O> {
	return {
		options,
		unknown: (key, _value, about) =>
			diagnostic(
				"RI-1054",
				`Unknown ${about} option "${key}". ${about} takes ${listed(options)}. The entry was ignored.`,
			),
		misplaced: {
			unit: (_key, value, about) =>
				diagnostic(
					"RI-1039",
					`Invalid ${about} unit "${value}". A named range has no unit. Set it on @fluid, @fluid text or @fluid spacing.`,
				),
			multiplier: (_key, value, about) =>
				diagnostic(
					"RI-1026",
					`Invalid ${about} multiplier "${value}". A multiplier applies only to spacing fluid utilities.`,
				),
		},
	};
}

/** `@fluid` and `@fluid spacing`: bounds, unit and multiplier. */
const FLUID_FAMILY = fluidSchema<FluidBounds & { unit?: FluidUnit; multiplier?: number }>({
	min: bound,
	max: bound,
	unit,
	multiplier,
});

/** `@fluid text`: bounds and unit — a multiplier is the spacing family's alone. */
const FLUID_TEXT = fluidSchema<FluidBounds & { unit?: FluidUnit }>({
	min: bound,
	max: bound,
	unit,
});

/** A named range: bounds only — the ramp unit is baked per family. */
const FLUID_RANGE = fluidSchema<FluidBounds>({ min: bound, max: bound });

/**
 * The bounds a body states, each held to the rem length it has to be
 * (RI-1022, RI-1023), where it is written: one value, one report, however many
 * ranges read it. Whether a range's bounds are in order is a question for the
 * range once every block is in ({@link finishFluid}).
 */
function checkBounds(stated: FluidBounds, about: string, report: Report): void {
	if (stated.min !== undefined && parseRemValue(stated.min) === null) {
		report.report(
			diagnostic(
				"RI-1022",
				`Invalid ${about} min "${stated.min}". Use a rem length such as "20rem".`,
			),
		);
	}
	if (stated.max !== undefined && parseRemValue(stated.max) === null) {
		report.report(
			diagnostic(
				"RI-1023",
				`Invalid ${about} max "${stated.max}". Use a rem length such as "80rem".`,
			),
		);
	}
}

// A bound that is absent is not yet configured, not invalid: a later @fluid
// block can still state it, and until one does the fluid utilities simply do
// not resolve. Only a range with both ends readable is checked.
function checkRange(config: FluidConfig, about: string, report: Report): void {
	const min = config.min !== undefined ? parseRemValue(config.min) : null;
	const max = config.max !== undefined ? parseRemValue(config.max) : null;
	if (min !== null && max !== null && max <= min) {
		report.report(
			diagnostic(
				"RI-1024",
				`Invalid ${about} range: max "${config.max}" must be greater than min "${config.min}". Make max larger.`,
			),
		);
	}
}

/**
 * Read one body's options onto `target` through `schema`: what the body
 * states, and nothing else — the bounds it leaves out are filled once every
 * block is in ({@link finishFluid}), so a global `@fluid` written after an
 * override still reaches it. Returns the name a range goes by in {@link finishFluid}
 * when the body states a bound of it, which is what its check is filed under.
 */
function applyFluidBody<O extends FluidConfig>(
	target: FluidConfig,
	schema: OptionSchema<O>,
	entries: Iterable<Entry>,
	key: string,
	report: BodyReport,
): readonly string[] {
	const about = labelOf(key);
	const read: FluidConfig = readBodyOptions(schema, entries, report, about);
	Object.assign(target, read);
	checkBounds(read, about, report);
	return read.min !== undefined || read.max !== undefined ? [key] : [];
}

/** What a warning calls the range `key`: `@fluid`, `@fluid text`, `@fluid compact`. */
const labelOf = (key: string): string => (key === "" ? "@fluid" : `@fluid ${key}`);

/**
 * Read a `@fluid` directive's global range onto the theme. The two families'
 * ranges are the bodies `@fluid text` and `@fluid spacing` name
 * ({@link FLUID_PRELUDES}), and any other prelude names a range of its own
 * ({@link NAMED_FLUID_RANGE}).
 */
export function resolveFluid({ theme, entries, report }: ResolveContext): readonly string[] {
	const global: FluidConfig = { ...theme.fluid };
	theme.fluid = global;
	return applyFluidBody(global, FLUID_FAMILY, entries, "", report);
}

/**
 * `@fluid compact { … }`: a range of its own, the scope class `fluid-<name>`
 * and the tokens `--fluid-<name>-{min,max}`. The name makes a class like any
 * other token, so it answers the name check an entry key does, under the code
 * the docs give a range name. Bounds only: a range has no unit or multiplier of
 * its own. Consecutive bodies for one range accumulate onto it.
 */
export const NAMED_FLUID_RANGE: DirectiveVariant = {
	about: "fluid",
	body: { grammar: FLAT_ENTRIES, removals: false, utilityBlocks: null },
	keys: "options",
	resolve: ({ theme, prelude: name = "", entries, report }) => {
		const named = checkName(report, name, {
			subject: "@fluid range name",
			classBase: true,
			dropped: "range",
			refused: (refused) =>
				diagnostic(
					"RI-1027",
					`Invalid @fluid range name "${refused}". Use "text", "spacing" or a name of letters, digits, hyphens and underscores.`,
				),
		});
		if (!named) return [];
		const range: FluidRange = { ...theme.fluidRanges[name] };
		theme.fluidRanges = { ...theme.fluidRanges, [name]: range };
		return applyFluidBody(range, FLUID_RANGE, entries, name, report);
	},
};

/** A family's own range, `@fluid <family> { … }`: its body read through `schema`, accumulating onto it. */
function fluidFamily<O extends FluidConfig>(
	family: "text" | "spacing",
	schema: OptionSchema<O>,
): DirectiveVariant {
	return {
		about: `fluid ${family}`,
		body: { grammar: FLAT_ENTRIES, removals: false, utilityBlocks: null },
		keys: "options",
		resolve: ({ theme, entries, report }) => {
			const target: FluidConfig = { ...theme.familyFluid[family] };
			theme.familyFluid = { ...theme.familyFluid, [family]: target };
			return applyFluidBody(target, schema, entries, family, report);
		},
	};
}

/**
 * The prelude keywords of `@fluid`: the families with a range of their own.
 * Any other prelude names a range ({@link resolveFluid}).
 */
export const FLUID_PRELUDES = {
	text: fluidFamily("text", FLUID_TEXT),
	spacing: fluidFamily("spacing", FLUID_FAMILY),
} as const satisfies Readonly<Record<string, DirectiveVariant>>;

/** Every range a theme holds, by the name {@link labelOf} reads: the global one first. */
function* fluidRanges(
	theme: Pick<WritableTheme, "fluid" | "familyFluid" | "fluidRanges">,
): Generator<readonly [string, FluidConfig]> {
	yield ["", theme.fluid];
	if (theme.familyFluid.text !== undefined) yield ["text", theme.familyFluid.text];
	if (theme.familyFluid.spacing !== undefined) yield ["spacing", theme.familyFluid.spacing];
	yield* Object.entries(theme.fluidRanges);
}

/**
 * `@fluid`'s registry `finish`, once every `@fluid` has merged: fill the bound
 * each override leaves out from the global range as it finally stands, with no
 * condition on which block came first, and check each range a block states a
 * bound of, once (RI-1024), under the block that stated one last. An override
 * that states no bound of its own is the global range, which is checked as
 * itself, so a wrong global range is reported once.
 */
export function finishFluid(
	theme: Pick<WritableTheme, "fluid" | "familyFluid" | "fluidRanges">,
	about: ReportAbout,
): void {
	const base = theme.fluid;
	for (const [key, range] of fluidRanges(theme)) {
		const states = range.min !== undefined || range.max !== undefined;
		if (range !== base) {
			if (range.min === undefined && base.min !== undefined) range.min = base.min;
			if (range.max === undefined && base.max !== undefined) range.max = base.max;
		}
		if (states) {
			checkRange(range, labelOf(key), { report: (found) => about("fluid", key, found) });
		}
	}
}
