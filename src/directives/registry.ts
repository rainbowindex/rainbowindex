/**
 * The directives, one row each: what a directive's body is, what its prelude is
 * to it, which classes its names make, how the body resolves into the theme, and
 * what has to run once every directive has merged (`finish`). The shape of a row
 * is foundation.ts's, so a row module need not import this one.
 *
 * The resolver is one loop over these rows: it reads each body once by the
 * row's grammar, hands the row its entries, and then runs every row's `finish`.
 * The RI-1124 check reads which classes each directive's names make from here
 * rather than from a list of its own.
 *
 * A row is built in one of the shapes rows.ts gives. One that merges names into
 * a theme record — every scale, `@animate`, `@color` — reads its overrides and
 * hands them to `merges`, where a removal is applied; one whose items append to
 * a theme list — `@font`, `@register`, `@custom` — reads them and hands them
 * to `appends`. A row module reads and returns; the builders write the theme.
 *
 * Adding a directive is a name in `DIRECTIVE_TYPE_NAMES` and a row here — the
 * row is a compile error until it is written.
 */

import type { FontSlot } from "../fonts/model.js";
import { colorVariable } from "../theme/colors.js";
import type { CustomVariant, PropertyRegistration } from "../theme/resolved-theme.js";
import { FLAT_SCALES, type FlatScaleDirective } from "../theme/scales.js";
import { SPECIAL_COLORS } from "../vocabulary/colors.js";
import { claimsAnimationBlock, readAnimateBody } from "./animate.js";
import { readCascade } from "./cascade.js";
import { COLOR_CAP, readColorBody } from "./color.js";
import { COLOR_DARK } from "./color-dark.js";
import { finishColors } from "./color-entry-value.js";
import { parseCustomVariantDirective } from "./custom.js";
import { FLAT_ENTRIES, NESTED_ENTRIES } from "./entries/scan.js";
import { FLUID_PRELUDES, finishFluid, NAMED_FLUID_RANGE, resolveFluid } from "./fluid.js";
import { FONT_CAP, fontSlotRedefined, readFontBody } from "./font.js";
import type { DirectiveSpec, Finish } from "./foundation.js";
import type { DirectiveType } from "./names.js";
import { PREFLIGHT_PRELUDE, readPreflight } from "./preflight.js";
import { readRegister, registerRedefined } from "./register.js";
import {
	appends,
	definedOnce,
	merges,
	NO_PRELUDE,
	options,
	READS_PRELUDE,
	raw,
	scale,
	settles,
	type ThemeList,
} from "./rows.js";
import { finishShadowAliases, SCALES, type ScaleNames, written } from "./scales.js";
import { resolveSource, SOURCE_BODY_REFUSED } from "./source.js";
import { readSpacing } from "./spacing.js";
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
		return [type, scale({ ...names, field, read: written }, { finish: finishes[type as D] })];
	});
	return Object.fromEntries(rows) as Record<D, DirectiveSpec>;
}

// ---------------------------------------------------------------------------
// The rows
// ---------------------------------------------------------------------------

/** The `@font` slots. */
const FONTS: ThemeList<FontSlot> = {
	get: (theme) => theme.fonts,
	set: (theme, fonts) => {
		theme.fonts = fonts;
	},
	nameOf: (slot) => slot.slot,
};

/** The `@register` registrations. */
const REGISTRATIONS: ThemeList<PropertyRegistration> = {
	get: (theme) => theme.registeredProperties,
	set: (theme, registrations) => {
		theme.registeredProperties = registrations;
	},
	nameOf: (registration) => registration.name,
};

/** The `@custom` variants. */
const CUSTOM_VARIANTS: ThemeList<CustomVariant> = {
	get: (theme) => theme.customVariants,
	set: (theme, variants) => {
		theme.customVariants = variants;
	},
	nameOf: (variant) => variant.name,
};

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
			grammar: NESTED_ENTRIES,
			removals: true,
			// An entry's keyframes are what tell it from a utility block.
			utilityBlocks: { prefix: "animate", claims: claimsAnimationBlock },
		},
		keys: "tokens",
		prelude: NO_PRELUDE,
		classes: { field: "animations", prefix: "animate" },
		resolve: merges("animations", ({ entries, report }) => readAnimateBody(entries, report)),
	},
	color: {
		// A colour name feeds `bg-`, `text-`, `border-`, `ring-` and more, so a
		// block would have no single family to land in: every block is a colour.
		body: {
			grammar: FLAT_ENTRIES,
			removals: true,
			utilityBlocks: null,
			cap: COLOR_CAP,
		},
		keys: "tokens",
		prelude: { ...NO_PRELUDE, keywords: { dark: COLOR_DARK } },
		// The RI-1124 check probes a colour through `bg-`, which is where the fixed
		// colour keywords live. `paper` and `ink` are the two that read a variable.
		classes: {
			field: "colors",
			prefix: "bg",
			ownToken: (name) => SPECIAL_COLORS[name] === colorVariable(name),
		},
		resolve: merges("colors", ({ entries, report }) => readColorBody(entries, report)),
		// Aliases and the names a value holds read the whole palette, which is
		// only complete once every @color directive has merged.
		finish: finishColors,
	},
	spacing: options(settles(readSpacing), { prelude: NO_PRELUDE }),
	// `@fluid text` and `@fluid spacing` are the families' own ranges, and any
	// other prelude names a range of its own.
	fluid: options(resolveFluid, {
		prelude: { otherwise: NAMED_FLUID_RANGE, keywords: FLUID_PRELUDES },
		// An override's missing bound is the global range's, which a later block
		// may still change: filled, and every range checked, once all are in.
		finish: finishFluid,
	}),
	font: {
		// Every block is a slot. The cap bounds the fetches the slots make.
		body: {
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
	preflight: options(settles(readPreflight), { prelude: PREFLIGHT_PRELUDE }),
	// A group of blocks, each a utility named as written, lifted out as a
	// scale's are; a prelude names one utility, whose body is its CSS.
	utility: {
		body: {
			grammar: NESTED_ENTRIES,
			removals: false,
			utilityBlocks: { prefix: null, claims: null },
		},
		keys: "tokens",
		prelude: { otherwise: NAMED_UTILITY },
		classes: null,
		resolve: readUtilityGroup,
	},
	custom: raw(
		appends(CUSTOM_VARIANTS, ({ prelude, raw: body, report }) => {
			const variant = parseCustomVariantDirective(body?.text ?? "", prelude, report);
			return variant === null ? [] : [variant];
		}),
	),
	// The prelude is a pattern or an `inline(…)` list, and a body is refused:
	// a scan would read the pattern as a key and report a `x: initial` in it
	// as a removal the directive does not take.
	source: raw(resolveSource, SOURCE_BODY_REFUSED),
	cascade: options(
		settles((context) => {
			context.theme.layer = readCascade(context);
		}),
		{ prelude: READS_PRELUDE },
	),
	register: options(appends(REGISTRATIONS, readRegister), {
		finish: definedOnce("register", REGISTRATIONS, registerRedefined),
	}),
} as const satisfies { readonly [D in DirectiveType]: DirectiveSpec };
