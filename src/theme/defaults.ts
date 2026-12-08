/**
 * The theme before any directive: the static data that ships if the user writes
 * no directives. The colour palette, the spacing base and the elevation shadows
 * ship a value; every other named scale starts empty and is filled by its
 * directive. Dark mode and the preflight start from their own defaults
 * ({@link DEFAULT_DARK_CONFIG}, {@link DEFAULT_PREFLIGHT}), and everything else
 * the directives settle starts empty.
 */
import { DEFAULT_COLORS } from "./color/colors.js";
import { DEFAULT_DARK_CONFIG } from "./dark-mode.js";
import { DEFAULT_SHADOWS } from "./elevation.js";
import { DEFAULT_PREFLIGHT } from "./preflight.js";
import type { ThemeScales, WritableTheme } from "./resolved-theme.js";
import { type FlatScaleRecords, flatScaleRecords } from "./scales.js";

/** The spacing base a theme ships with: the one value `@spacing { base }` replaces. */
const DEFAULT_SPACING: Readonly<ThemeScales["spacing"]> = Object.freeze({
	base: "0.25rem",
});

/** The flat scales that ship with values, by field; every other one starts empty. */
const SHIPPED_SCALES: Readonly<Partial<FlatScaleRecords>> = Object.freeze({
	shadows: DEFAULT_SHADOWS,
});

/**
 * The scales as they stand before any directive runs: the shipped colour
 * palette ({@link DEFAULT_COLORS}), the spacing base ({@link DEFAULT_SPACING}),
 * the flat scales that ship values ({@link SHIPPED_SCALES}), which their
 * directive merges onto, and every other scale of {@link ThemeScales} empty
 * until its directive fills it. `@fluid` carries no viewport range until one is
 * declared, so the fluid utilities stay inert.
 *
 * A fresh, writable copy every call, with every scale its own object: the
 * shipped defaults are frozen, this is the one place that copies them, and
 * nothing two themes share can be changed through either.
 */
function emptyTheme(): ThemeScales {
	return {
		...flatScaleRecords((field) => ({ ...SHIPPED_SCALES[field] })),
		spacing: { ...DEFAULT_SPACING },
		colors: { ...DEFAULT_COLORS },
		text: {},
		weights: {},
		fluid: {},
		familyFluid: {},
		animations: {},
		radii: {},
		fluidRanges: {},
		fonts: [],
	};
}

/**
 * Every field of a theme as it stands before any directive runs: the scales
 * ({@link emptyTheme}), dark mode and the preflight at their defaults, no
 * corner shape, and no custom utility, variant, source, layer or registered
 * property. The one answer to "what is a theme with no directives": a
 * stylesheet with none resolves to exactly this.
 *
 * A fresh, writable copy every call, as {@link emptyTheme} is.
 */
export function defaultTheme(): WritableTheme {
	return {
		...emptyTheme(),
		darkConfig: { ...DEFAULT_DARK_CONFIG },
		corner: null,
		preflight: { ...DEFAULT_PREFLIGHT },
		customUtilities: [],
		customVariants: [],
		sources: [],
		layer: null,
		registeredProperties: [],
	};
}
