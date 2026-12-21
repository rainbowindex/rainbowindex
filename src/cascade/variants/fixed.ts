/**
 * The variants spelled by one fixed name — pseudo-classes, pseudo-elements,
 * the environment media queries, and the selectors that place the `&`
 * themselves. Where each one sorts is not written here: it is the variant's
 * place in `VARIANT_TIERS` (cascade/variant-tiers.ts), found by its name.
 */

import type { DarkVariantStrategy } from "../../theme/dark-mode.js";
import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import type {
	PseudoElementVariantName,
	RetargetingVariantName,
} from "../../vocabulary/pseudo-elements.js";
import { isRankedName, rankedOrder } from "../variant-tiers.js";
import type { ResolvedVariant } from "../wrappers.js";
import {
	atRuleWrapper,
	authoredSelector,
	STARTING_STYLE_WRAPPER,
	selectorUnderAtRule,
	stateWrapper,
	type VariantWrapper,
	withAlternate,
} from "../wrappers.js";

type FixedKind = "pseudo-class" | "pseudo-element" | "media" | "special";

/**
 * A fixed variant: its kind and its wrapper. Its place in the cascade is its
 * name's in `VARIANT_TIERS`, one ordered list for every variant, so that two
 * variants are ordered by reading one table rather than by comparing numbers
 * picked in two files. A name added here with no place there fails as this
 * module loads ({@link FIXED_RESOLVED}).
 */
export interface FixedVariant {
	readonly kind: FixedKind;
	readonly wrapper: VariantWrapper;
	/** The wrapper under a theme, for a variant whose condition the theme
	 *  decides: `dark` and `light`, by its dark-mode strategy. */
	readonly forTheme?: (theme: ResolvedTheme) => VariantWrapper;
}

const pseudoClass = (state: string): FixedVariant => ({
	kind: "pseudo-class",
	wrapper: Object.freeze(stateWrapper(state)),
});
const pseudoElement = (state: string): FixedVariant => ({
	kind: "pseudo-element",
	wrapper: Object.freeze(stateWrapper(state)),
});
const media = (atRule: string): FixedVariant => ({
	kind: "media",
	wrapper: Object.freeze(atRuleWrapper(atRule)),
});
const special = (selector: string): FixedVariant => ({
	kind: "special",
	wrapper: Object.freeze(authoredSelector(selector)),
});

/** The media query each colour scheme's variant means under the `media` strategy, and the OS preference under `appearance`. */
const SCHEME_MEDIA = {
	dark: "@media (prefers-color-scheme: dark)",
	light: "@media (prefers-color-scheme: light)",
} as const;

/**
 * The selector of each pseudo-element variant, keyed by the names
 * the vocabulary spells (vocabulary/pseudo-elements.ts): that list is what the
 * merge reads to keep a pseudo-element in its place in a variant stack, so the
 * engine's rows are built from it rather than beside it. A name in the list
 * with no row here, or a row for a name the list lacks, is a type error.
 */
const PSEUDO_ELEMENTS: Readonly<Record<PseudoElementVariantName, FixedVariant>> = {
	before: pseudoElement("::before"),
	after: pseudoElement("::after"),
	placeholder: pseudoElement("::placeholder"),
	file: pseudoElement("::file-selector-button"),
	marker: pseudoElement("::marker"),
	selection: pseudoElement("::selection"),
	"first-line": pseudoElement("::first-line"),
	"first-letter": pseudoElement("::first-letter"),
	backdrop: pseudoElement("::backdrop"),
	"details-content": pseudoElement("::details-content"),
};

/**
 * The selector of each variant that retargets the match away from
 * the element the class is on, keyed by the names the vocabulary spells
 * (vocabulary/pseudo-elements.ts), as {@link PSEUDO_ELEMENTS} is.
 */
const RETARGETING: Readonly<Record<RetargetingVariantName, FixedVariant>> = {
	"*": special(":is(& > *)"),
	"**": special(":is(& *)"),
};

/**
 * Every variant spelled by one fixed name. Key order is what `listVariants`
 * enumerates, and the generated `Variant` union and the editor's completions both
 * read it; it decides nothing about where a variant sorts.
 */
export const FIXED_VARIANTS: Readonly<Record<string, FixedVariant>> = Object.freeze({
	hover: pseudoClass(":hover"),
	focus: pseudoClass(":focus"),
	"focus-visible": pseudoClass(":focus-visible"),
	"focus-within": pseudoClass(":focus-within"),
	active: pseudoClass(":active"),
	visited: pseudoClass(":visited"),
	disabled: pseudoClass(":disabled"),
	enabled: pseudoClass(":enabled"),
	checked: pseudoClass(":checked"),
	indeterminate: pseudoClass(":indeterminate"),
	required: pseudoClass(":required"),
	valid: pseudoClass(":valid"),
	invalid: pseudoClass(":invalid"),
	empty: pseudoClass(":empty"),
	first: pseudoClass(":first-child"),
	last: pseudoClass(":last-child"),
	odd: pseudoClass(":nth-child(odd)"),
	even: pseudoClass(":nth-child(even)"),
	only: pseudoClass(":only-child"),
	"first-of-type": pseudoClass(":first-of-type"),
	"last-of-type": pseudoClass(":last-of-type"),
	"only-of-type": pseudoClass(":only-of-type"),
	target: pseudoClass(":target"),
	default: pseudoClass(":default"),
	optional: pseudoClass(":optional"),
	"user-valid": pseudoClass(":user-valid"),
	"user-invalid": pseudoClass(":user-invalid"),
	"in-range": pseudoClass(":in-range"),
	"out-of-range": pseudoClass(":out-of-range"),
	"placeholder-shown": pseudoClass(":placeholder-shown"),
	autofill: pseudoClass(":autofill"),
	"read-only": pseudoClass(":read-only"),

	// The pseudo-elements, in the vocabulary's order (PSEUDO_ELEMENTS, above).
	...PSEUDO_ELEMENTS,

	// The media queries. `dark` is a condition like any other, so its rule follows the base it
	// overrides. Its wrapper here is the `media` strategy's; which condition `dark`
	// and `light` mean is the theme's decision ({@link appearanceVariant}).
	dark: {
		...media(SCHEME_MEDIA.dark),
		forTheme: (theme) => appearanceVariant("dark", theme.darkConfig.variant),
	},
	portrait: media("@media (orientation: portrait)"),
	landscape: media("@media (orientation: landscape)"),
	print: media("@media print"),
	"motion-safe": media("@media (prefers-reduced-motion: no-preference)"),
	"motion-reduce": media("@media (prefers-reduced-motion: reduce)"),
	light: {
		...media(SCHEME_MEDIA.light),
		forTheme: (theme) => appearanceVariant("light", theme.darkConfig.variant),
	},
	"contrast-more": media("@media (prefers-contrast: more)"),
	"contrast-less": media("@media (prefers-contrast: less)"),
	"forced-colors": media("@media (forced-colors: active)"),
	"inverted-colors": media("@media (inverted-colors: inverted)"),
	"pointer-fine": media("@media (pointer: fine)"),
	"pointer-coarse": media("@media (pointer: coarse)"),
	"pointer-none": media("@media (pointer: none)"),
	"any-pointer-fine": media("@media (any-pointer: fine)"),
	"any-pointer-coarse": media("@media (any-pointer: coarse)"),
	"any-pointer-none": media("@media (any-pointer: none)"),
	noscript: media("@media (scripting: none)"),
	starting: { kind: "media", wrapper: STARTING_STYLE_WRAPPER },

	// Selectors that place the `&` themselves.
	inert: special("&:is([inert], [inert] *)"),
	rtl: special('&:where(:dir(rtl), [dir="rtl"], [dir="rtl"] *)'),
	ltr: special('&:where(:dir(ltr), [dir="ltr"], [dir="ltr"] *)'),
	open: special("&:is([open], :popover-open, :open)"),

	// The retargeting variants, in the vocabulary's order (RETARGETING, above).
	...RETARGETING,
});

/**
 * Each fixed variant resolved once: a shared, frozen answer per name, placed
 * by its name in `VARIANT_TIERS`. A fixed variant the table does not rank
 * throws here, as the module loads, rather than sorting somewhere by accident.
 */
const FIXED_RESOLVED: ReadonlyMap<string, ResolvedVariant> = new Map(
	Object.entries(FIXED_VARIANTS).map(([name, { wrapper }]) => {
		if (!isRankedName(name)) {
			throw new Error(
				`The fixed variant "${name}" has no place in VARIANT_TIERS (cascade/variant-tiers.ts).`,
			);
		}
		return [name, Object.freeze({ wrapper, order: rankedOrder(name) })];
	}),
);

/**
 * Build the wrapper for `dark:` / `light:` from the theme's chosen strategy.
 *
 * The whole point is that this agrees with when the *tokens* flip. Tokens use
 * `light-dark()`, which follows `color-scheme`, which the shipped preflight
 * drives from `html[data-appearance]` layered over the OS preference — so the
 * `appearance` strategy reproduces exactly that, in two branches:
 *
 *   :where(html[data-appearance="dark"]) &
 *   @media (prefers-color-scheme: dark) { :where(html:not([data-appearance="light"])) & }
 *
 * The first is the explicit choice; the second is the OS preference where the
 * page has not overridden it. `light:` is the mirror image.
 *
 * `:where()` keeps the added specificity at zero, so `dark:bg-white` still loses
 * to a later `bg-black` exactly as the media-query form does.
 */
function appearanceVariant(
	variant: "dark" | "light",
	strategy: DarkVariantStrategy,
): VariantWrapper {
	const mediaWrapper = FIXED_VARIANTS[variant].wrapper;
	if (strategy.kind === "media") return mediaWrapper;
	if (strategy.kind === "selector") {
		// One branch: a selector strategy ignores the OS preference, as it does
		// in the Tailwind projects it exists for. The other appearance is the
		// negation, so `light:` under `selector(.dark)` means "not .dark".
		const sel = strategy.selector;
		return Object.freeze(
			authoredSelector(
				variant === "dark" ? `:where(${sel}, ${sel} *) &` : `:where(:not(${sel}, ${sel} *)) &`,
			),
		);
	}
	const overridden = variant === "dark" ? "light" : "dark";
	return Object.freeze(
		withAlternate(
			`:where(html[data-appearance="${variant}"]) &`,
			Object.freeze(
				selectorUnderAtRule(
					`:where(html:not([data-appearance="${overridden}"])) &`,
					SCHEME_MEDIA[variant],
				),
			),
		),
	);
}

/** A fixed name resolved, under the theme where the theme decides it (`FixedVariant.forTheme`), or null when it is none. */
export function resolveFixed(variant: string, theme: ResolvedTheme): ResolvedVariant | null {
	const fixed = FIXED_RESOLVED.get(variant);
	if (fixed === undefined) return null;
	const { forTheme } = FIXED_VARIANTS[variant];
	return forTheme === undefined ? fixed : { wrapper: forTheme(theme), order: fixed.order };
}
