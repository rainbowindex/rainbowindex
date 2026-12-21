/**
 * The directives, one row each: what a directive's body is, what its prelude is
 * to it, which classes its names make, how the body resolves into the theme, and
 * what has to run once every directive has merged (`finish`) and on the
 * finished theme (`settled`). The shape of a row is foundation.ts's, so a row
 * module need not import this one.
 *
 * A row is built in one of the shapes rows.ts gives, whose builders write the
 * theme: a row reads its body and returns what it read. Names merge into a
 * theme record (`merges`: every scale, `@animate`, `@color`), items append to
 * a theme list (`appends`: `@font`, `@register`, `@custom`, `@source`, a named
 * `@utility`), and options settle a field (`settles`, `configures`).
 *
 * Adding a directive is a name in `DIRECTIVE_TYPE_NAMES` and a row here — the
 * row is a compile error until it is written.
 */

import { POLES } from "../theme/color/colors.js";
import { FLAT_SCALES, type FlatScaleDirective } from "../theme/scales.js";
import { claimsAnimationBlock, readAnimateBody } from "./animate.js";
import { readCascade } from "./cascade.js";
import { COLOR_CAP, readColorBody } from "./color.js";
import { COLOR_DARK } from "./color-dark.js";
import { finishColors } from "./color-entry-value.js";
import {
	CUSTOM_VARIANT_NAME,
	dropShadowedCustomVariants,
	parseCustomVariantDirective,
} from "./custom.js";
import { FLAT_ENTRIES, NESTED_ENTRIES } from "./entries/scan.js";
import { FLUID_PRELUDES, finishFluid, NAMED_FLUID_RANGE, resolveFluid } from "./fluid.js";
import { FONT_CAP, fontSlotRedefined, readFontBody } from "./font.js";
import type { DirectiveSpec, Finish, NamedRecord, ScaleNames } from "./foundation.js";
import type { DirectiveType } from "./names.js";
import { PREFLIGHT_PRELUDE, readPreflight } from "./preflight.js";
import { readRegister, registerRedefined } from "./register.js";
import {
	appends,
	CUSTOM_VARIANTS,
	configures,
	definedOnce,
	FONTS,
	fieldSlot,
	merges,
	NO_PRELUDE,
	optional,
	options,
	READS_PRELUDE,
	REGISTRATIONS,
	readsText,
	raw,
	SOURCES,
	scale,
	settles,
} from "./rows.js";
import { SCALES, writtenScale } from "./scales.js";
import { finishShadowAliases } from "./shadow.js";
import { parseSource, SOURCE_BODY_REFUSED } from "./source.js";
import { checkSpacingBase, SPACING_OPTIONS } from "./spacing.js";
import { NAMED_UTILITY, readUtilityGroup } from "./utility.js";

/** The theme records the flat scales fill, each holding values as written. */
type FlatField = (typeof FLAT_SCALES)[FlatScaleDirective]["field"];

/**
 * A row per flat scale, keyed as FLAT_SCALES is — by directive type, which
 * every key of it has to be for this to compile. The table is the theme's
 * (theme/scales.ts), which reads no directive, so this is where its keys are
 * held to the directive names, where a scale's `finish` is added, and where a
 * scale with no class family is read as the variants it names (`@breakpoint`).
 */
function flatScaleRows<D extends DirectiveType>(
	scales: Readonly<Record<D, { readonly field: FlatField; readonly family: string | null }>>,
	finishes: Partial<Readonly<Record<D, Finish>>>,
): Readonly<Record<D, DirectiveSpec>> {
	const rows = Object.entries<{ readonly field: FlatField; readonly family: string | null }>(
		scales,
	).map(([type, { field, family }]) => {
		const names: ScaleNames =
			family === null ? { keys: "variants", family } : { keys: "tokens", family };
		return [type, scale({ ...names, field, read: writtenScale }, { finish: finishes[type as D] })];
	});
	return Object.fromEntries(rows) as Record<D, DirectiveSpec>;
}

// ---------------------------------------------------------------------------
// The rows
// ---------------------------------------------------------------------------

/**
 * Every directive's row. Row order is the order RI-1124 reports the scales in:
 * `@rounded`, the flat scales, `@weight`, `@text`, `@animate`, `@color`.
 */
export const DIRECTIVES = {
	// The prelude is the corner shape (`@rounded squircle`).
	rounded: scale(SCALES.rounded, { prelude: READS_PRELUDE }),
	// `alias: shadow-md` names another shadow, which may be declared in a
	// later block.
	...flatScaleRows(FLAT_SCALES, { shadow: finishShadowAliases }),
	weight: scale(SCALES.weight),
	text: scale(SCALES.text),
	animate: {
		body: {
			kind: "entries",
			grammar: NESTED_ENTRIES,
			removals: true,
			// An entry's keyframes are what tell it from a utility block.
			utilityBlocks: { prefix: "animate", claims: claimsAnimationBlock },
		},
		keys: "tokens",
		prelude: NO_PRELUDE,
		classes: { field: "animations", prefix: "animate" },
		...merges("animations", ({ entries, report }) => readAnimateBody(entries, report)),
	},
	color: {
		// A colour name feeds `bg-`, `text-`, `border-`, `ring-` and more, so a
		// block would have no single family to land in: every block is a colour.
		body: {
			kind: "entries",
			grammar: FLAT_ENTRIES,
			removals: true,
			utilityBlocks: null,
			cap: COLOR_CAP,
		},
		keys: "tokens",
		prelude: { ...NO_PRELUDE, keywords: { dark: COLOR_DARK } },
		// The RI-1124 check probes a colour through `bg-`, which is where the fixed
		// colour keywords live. The poles, `paper` and `ink`, are the two that read
		// a variable.
		classes: {
			field: "colors",
			prefix: "bg",
			ownToken: (name) => Object.hasOwn(POLES, name),
		},
		...merges("colors", ({ entries, report }) => readColorBody(entries, report)),
		// Aliases and the names a value holds read the whole palette, which is
		// only complete once every @color directive has merged.
		finish: finishColors,
	},
	spacing: options(
		configures(fieldSlot("spacing"), SPACING_OPTIONS, {
			about: "@spacing",
			check: checkSpacingBase,
		}),
		{ prelude: NO_PRELUDE },
	),
	// `@fluid text` and `@fluid spacing` are the families' own ranges, and any
	// other prelude names a range of its own.
	fluid: options(resolveFluid, {
		prelude: {
			otherwise: { kind: "variant", variant: NAMED_FLUID_RANGE },
			keywords: FLUID_PRELUDES,
		},
		// An override's missing bound is the global range's, which a later block
		// may still change: filled, and every range checked, once all are in.
		finish: finishFluid,
	}),
	font: {
		// Every block is a slot. The cap bounds the fetches the slots make.
		body: {
			kind: "entries",
			grammar: NESTED_ENTRIES,
			removals: false,
			utilityBlocks: null,
			cap: FONT_CAP,
		},
		keys: "tokens",
		prelude: NO_PRELUDE,
		classes: null,
		resolve: appends(FONTS, ({ entries, report }) => readFontBody(entries, report)),
		finish: definedOnce("font", FONTS, fontSlotRedefined),
	},
	preflight: options(settles("preflight", readPreflight), { prelude: PREFLIGHT_PRELUDE }),
	// A group of blocks, each a utility named as written, lifted out as a
	// scale's are; a prelude names one utility, whose body is its CSS.
	utility: {
		body: {
			kind: "entries",
			grammar: NESTED_ENTRIES,
			removals: false,
			utilityBlocks: { prefix: null, claims: null },
		},
		keys: "tokens",
		prelude: { otherwise: { kind: "variant", variant: NAMED_UTILITY } },
		classes: null,
		resolve: readUtilityGroup,
	},
	custom: raw(
		appends(
			CUSTOM_VARIANTS,
			readsText(({ prelude, raw: body, report }) =>
				optional(parseCustomVariantDirective(body.text, prelude, report)),
			),
		),
		{
			preludeName: CUSTOM_VARIANT_NAME,
			// Whether a built-in variant answers a name can only be asked of the
			// whole theme: `md` is one where `@breakpoint` declares it.
			settled: dropShadowedCustomVariants,
		},
	),
	// The prelude is a pattern or an `inline(…)` list, and a body is refused:
	// a scan would read the pattern as a key and report a `x: initial` in it
	// as a removal the directive does not take.
	source: raw(
		appends(SOURCES, ({ prelude, report }) => optional(parseSource(prelude ?? "", report))),
		{ body: SOURCE_BODY_REFUSED },
	),
	cascade: options(settles("layer", readCascade), { prelude: READS_PRELUDE }),
	register: options(appends(REGISTRATIONS, readRegister), {
		finish: definedOnce("register", REGISTRATIONS, registerRedefined),
	}),
} as const satisfies { readonly [D in DirectiveType]: DirectiveSpec };

/**
 * The record of a resolved theme that `directive`'s names merge into: a
 * scale's, `@animate`'s animations or `@color`'s palette. Null for a directive
 * whose body appends to a list, settles a field or is read whole.
 */
export function themeFieldOf(directive: DirectiveType): NamedRecord | null {
	const row: DirectiveSpec = DIRECTIVES[directive];
	return row.record ?? null;
}
