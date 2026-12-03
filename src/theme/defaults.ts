/**
 * The theme before any directive: the static data that ships if the user writes
 * no directives. Only the colour palette and the spacing base ship a value;
 * every named scale starts empty and is filled by its directive. Dark mode and
 * the preflight start from their own defaults ({@link DEFAULT_DARK_CONFIG},
 * {@link DEFAULT_PREFLIGHT}), and everything else the directives settle starts
 * empty.
 */
import { DEFAULT_COLORS } from "./colors.js";
import { DEFAULT_DARK_CONFIG } from "./dark-mode.js";
import { DEFAULT_PREFLIGHT } from "./preflight.js";
import type { ThemeScales, WritableTheme } from "./resolved-theme.js";
import { flatScaleRecords } from "./scales.js";

/** The spacing base a theme ships with: the one value `@spacing { base }` replaces. */
const DEFAULT_SPACING: Readonly<ThemeScales["spacing"]> = Object.freeze({
	base: "0.25rem",
});

/**
 * The scales as they stand before any directive runs: the shipped colour
 * palette ({@link DEFAULT_COLORS}), the spacing base ({@link DEFAULT_SPACING}),
 * and every named scale empty — the tokens come from `@text`, `@breakpoint`,
 * `@shadow`, `@weight`, `@ease`, `@animate`, `@blur`, `@rounded`, `@z`,
 * `@leading`, `@tracking`, `@opacity`, `@duration` and `@font`, and `@fluid`
 * carries no viewport range until one is declared, so the fluid utilities stay
 * inert. {@link defaultTheme}, which the resolver (directives/resolver.ts)
 * starts the theme it builds from, holds these.
 *
 * A fresh, writable copy every call, with every scale its own object: the
 * resolver writes into what it gets, and nothing two themes share can be
 * changed through either.
 */
function emptyTheme(): ThemeScales {
	return {
		...flatScaleRecords(() => ({})),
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
 * property. The one answer to "what is a theme with no directives": the
 * resolver (directives/resolver.ts) starts from it, so a stylesheet with none
 * resolves to exactly this, which `__tests__/theme/theme.test.ts` holds.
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
