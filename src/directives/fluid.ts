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
 * over what a permissive schema let through. Each body is read over its range
 * as a copy, so `finishFluid` fills the copies the theme holds.
 */

import { readNumber } from "../css/numbers.js";
import { diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import { proseList } from "../text.js";
import {
	FLUID_FAMILIES,
	FLUID_UNITS,
	type FluidConfig,
	type FluidFamily,
	type FluidRange,
	parseRemValue,
} from "../theme/fluid.js";
import type { WritableTheme } from "../theme/resolved-theme.js";
import type { DirectiveVariant, ReportAbout, Resolve } from "./foundation.js";
import {
	anyValue,
	type OptionMessage,
	type OptionSchema,
	oneOf,
	option,
	unknownOption,
} from "./options.js";
import { checkName } from "./report.js";
import { configures, OPTIONS_BODY, type ThemeSlot } from "./rows.js";

/** A spacing multiplier: a number above 1. */
const aMultiplier = (value: string): number | undefined => {
	const n = readNumber(value);
	return n !== null && n > 1 ? n : undefined;
};

// The options of the `@fluid` bodies. `about` in their messages is the
// directive as the author wrote it — `@fluid text`, `@fluid compact` — so each
// names the body the option was found in.

const bound = option(anyValue);

const unit = option(oneOf(...FLUID_UNITS), (_key, value, about) =>
	diagnostic("RI-1025", `Invalid ${about} unit "${value}". Use ${proseList(FLUID_UNITS, "or")}.`),
);

const multiplier = option(aMultiplier, (_key, value, about) =>
	diagnostic("RI-1026", `Invalid ${about} multiplier "${value}". Use a number greater than 1.`),
);

/**
 * What every `@fluid` body says of a key it does not take: the unit and the
 * multiplier each say where they belong, and any other key is unknown
 * ({@link unknownOption}).
 */
const MISPLACED: Readonly<Record<string, OptionMessage>> = {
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
};

/** `@fluid` and `@fluid spacing`: bounds, unit and multiplier. */
const FLUID_FAMILY: OptionSchema<FluidConfig> = {
	options: { min: bound, max: bound, unit, multiplier },
	unknown: unknownOption,
	misplaced: MISPLACED,
};

/** `@fluid text`: bounds and unit — a multiplier is the spacing family's alone. */
const FLUID_TEXT: OptionSchema<Omit<FluidConfig, "multiplier">> = {
	options: { min: bound, max: bound, unit },
	unknown: unknownOption,
	misplaced: MISPLACED,
};

/** A named range: bounds only — the ramp unit is baked per family. */
const FLUID_RANGE: OptionSchema<FluidRange> = {
	options: { min: bound, max: bound },
	unknown: unknownOption,
	misplaced: MISPLACED,
};

/** Each bound, the code that says it is no rem length, and the length it shows. */
const BOUNDS = [
	["min", "RI-1022", "20rem"],
	["max", "RI-1023", "80rem"],
] as const;

/**
 * The bounds a body states, each held to the rem length it has to be
 * (RI-1022, RI-1023), where it is written: one value, one report, however many
 * ranges read it. Whether a range's bounds are in order is a question for the
 * range once every block is in ({@link finishFluid}). Returns the name a range
 * goes by in {@link finishFluid} when the body states a bound of it, which is
 * what its check is filed under.
 */
function checkBounds(key: string): (stated: FluidRange, report: Report, about: string) => string[] {
	return (stated, report, about) => {
		for (const [side, code, example] of BOUNDS) {
			const value = stated[side];
			if (value === undefined || parseRemValue(value) !== null) continue;
			report.report(
				diagnostic(
					code,
					`Invalid ${about} ${side} "${value}". Use a rem length such as "${example}".`,
				),
			);
		}
		return stated.min !== undefined || stated.max !== undefined ? [key] : [];
	};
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

/** What a warning calls the range `key`: `@fluid`, `@fluid text`, `@fluid compact`. */
const labelOf = (key: string): string => (key === "" ? "@fluid" : `@fluid ${key}`);

/**
 * One `@fluid` body: the options `schema` reads, over the range `slot` holds —
 * what the body states, and nothing else: the bounds it leaves out are filled
 * once every block is in ({@link finishFluid}), so a global `@fluid` written
 * after an override still reaches it. Consecutive bodies for one range
 * accumulate onto it.
 */
const fluidBody = <T extends FluidConfig, O extends Partial<T>>(
	slot: ThemeSlot<T>,
	schema: OptionSchema<O>,
	key: string,
): Resolve => configures(slot, schema, { about: labelOf(key), check: checkBounds(key) });

/**
 * `@fluid { … }`: the global range. The two families' ranges are the bodies
 * `@fluid text` and `@fluid spacing` name ({@link FLUID_PRELUDES}), and any
 * other prelude names a range of its own ({@link NAMED_FLUID_RANGE}).
 */
export const resolveFluid = fluidBody(
	{
		get: (theme) => theme.fluid,
		set: (theme, range) => {
			theme.fluid = range;
		},
	},
	FLUID_FAMILY,
	"",
);

/**
 * `@fluid compact { … }`: a range of its own, the scope class `fluid-<name>`
 * and the tokens `--fluid-<name>-{min,max}`. The name makes a class like any
 * other token, so it answers the name check an entry key does, under the code
 * the docs give a range name. Bounds only: a range has no unit or multiplier of
 * its own.
 */
export const NAMED_FLUID_RANGE: DirectiveVariant = {
	about: "fluid",
	body: OPTIONS_BODY,
	keys: "options",
	resolve: (context) => {
		const { prelude: name = "", report } = context;
		const named = checkName(report, name, {
			subject: "@fluid range name",
			classBase: true,
			dropped: "range",
			also: ' "text" and "spacing" configure the built-in ranges.',
			code: "RI-1027",
		});
		if (!named) return [];
		const range: ThemeSlot<FluidRange> = {
			get: (theme) => theme.fluidRanges[name],
			set: (theme, value) => {
				theme.fluidRanges = { ...theme.fluidRanges, [name]: value };
			},
		};
		return fluidBody(range, FLUID_RANGE, name)(context);
	},
};

/** A family's own range, as the theme holds it. */
const familyRange = (family: FluidFamily): ThemeSlot<FluidConfig> => ({
	get: (theme) => theme.familyFluid[family],
	set: (theme, range) => {
		theme.familyFluid = { ...theme.familyFluid, [family]: range };
	},
});

/** Each family's body: the text family takes no multiplier. */
const FAMILY_BODY: Readonly<Record<FluidFamily, Resolve>> = {
	text: fluidBody(familyRange("text"), FLUID_TEXT, "text"),
	spacing: fluidBody(familyRange("spacing"), FLUID_FAMILY, "spacing"),
};

/**
 * The prelude keywords of `@fluid`: the families with a range of their own,
 * `@fluid <family> { … }`. Any other prelude names a range
 * ({@link NAMED_FLUID_RANGE}).
 */
export const FLUID_PRELUDES: Readonly<Record<string, DirectiveVariant>> = Object.fromEntries(
	FLUID_FAMILIES.map((family): [string, DirectiveVariant] => [
		family,
		{ about: `fluid ${family}`, body: OPTIONS_BODY, keys: "options", resolve: FAMILY_BODY[family] },
	]),
);

/** Every range a theme holds, by the name {@link labelOf} reads: the global one first. */
function* fluidRanges(
	theme: Pick<WritableTheme, "fluid" | "familyFluid" | "fluidRanges">,
): Generator<readonly [string, FluidConfig]> {
	yield ["", theme.fluid];
	for (const family of FLUID_FAMILIES) {
		const range = theme.familyFluid[family];
		if (range !== undefined) yield [family, range];
	}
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
