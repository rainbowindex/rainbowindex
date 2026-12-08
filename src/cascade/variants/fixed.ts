/**
 * The variants spelled by one fixed name — pseudo-classes, pseudo-elements,
 * the environment media queries, and the selectors that place the `&`
 * themselves — with the weight each one takes in the cascade.
 */

import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import type { DarkVariantStrategy } from "../../theme/dark-mode.js";
import {
	PSEUDO_ELEMENT_VARIANT_NAMES,
	type PseudoElementVariantName,
	RETARGETING_VARIANT_NAMES,
	type RetargetingVariantName,
} from "../../vocabulary/pseudo-elements.js";
import { weightOrder } from "../ordering.js";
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
 * A fixed variant: its kind, its wrapper, and its cascade weight. Weights use
 * the tier encoding documented in cascade/ordering.ts (the weight over 100,
 * floored, is the tier; the rest is the rank inside it). Keeping each variant's
 * weight next to its selector means a variant added here is weighted by
 * construction.
 *
 * Within a tier the ranks are Tailwind 4.3.3's own order, read off
 * `getClassOrder` rather than chosen here, because that order is half of what
 * makes two engines agree about which of two rules wins.
 */
export interface FixedVariant {
	readonly kind: FixedKind;
	readonly wrapper: VariantWrapper;
	readonly weight: number;
	/** The wrapper under a theme, for a variant whose condition the theme
	 *  decides: `dark` and `light`, by its dark-mode strategy. */
	readonly forTheme?: (theme: ResolvedTheme) => VariantWrapper;
}

const pseudoClass = (state: string, weight: number): FixedVariant => ({
	kind: "pseudo-class",
	wrapper: Object.freeze(stateWrapper(state)),
	weight,
});
const pseudoElement = (state: string, weight: number): FixedVariant => ({
	kind: "pseudo-element",
	wrapper: Object.freeze(stateWrapper(state)),
	weight,
});
const media = (atRule: string, weight: number): FixedVariant => ({
	kind: "media",
	wrapper: Object.freeze(atRuleWrapper(atRule)),
	weight,
});
const special = (selector: string, weight: number): FixedVariant => ({
	kind: "special",
	wrapper: Object.freeze(authoredSelector(selector)),
	weight,
});

/** The media query each colour scheme's variant means under the `media` strategy, and the OS preference under `appearance`. */
const SCHEME_MEDIA = {
	dark: "@media (prefers-color-scheme: dark)",
	light: "@media (prefers-color-scheme: light)",
} as const;

/**
 * The selector and weight of each pseudo-element variant, keyed by the names
 * the vocabulary spells (vocabulary/pseudo-elements.ts): that list is what the
 * merge reads to keep a pseudo-element in its place in a variant stack, so the
 * engine's rows are built from it rather than beside it. A name in the list
 * with no row here, or a row for a name the list lacks, is a type error.
 *
 * Tier 2, the part-of-the-element block.
 */
const PSEUDO_ELEMENTS: Readonly<Record<PseudoElementVariantName, FixedVariant>> = {
	before: pseudoElement("::before", 208),
	after: pseudoElement("::after", 209),
	placeholder: pseudoElement("::placeholder", 205),
	file: pseudoElement("::file-selector-button", 204),
	marker: pseudoElement("::marker", 202),
	selection: pseudoElement("::selection", 203),
	"first-line": pseudoElement("::first-line", 201),
	"first-letter": pseudoElement("::first-letter", 200),
	backdrop: pseudoElement("::backdrop", 206),
	"details-content": pseudoElement("::details-content", 207),
};

/**
 * The selector and weight of each variant that retargets the match away from
 * the element the class is on, keyed by the names the vocabulary spells
 * (vocabulary/pseudo-elements.ts), as {@link PSEUDO_ELEMENTS} is.
 *
 * Tier 1: Tailwind puts these below everything else.
 */
const RETARGETING: Readonly<Record<RetargetingVariantName, FixedVariant>> = {
	"*": special(":is(& > *)", 100),
	"**": special(":is(& *)", 101),
};

/**
 * Every variant spelled by one fixed name. Key order is what `listVariants`
 * enumerates, and the generated `Variant` union and the editor's completions both
 * read it.
 *
 * Weights are tier 3, the state block, unless a comment says otherwise.
 */
export const FIXED_VARIANTS: Readonly<Record<string, FixedVariant>> = Object.freeze({
	hover: pseudoClass(":hover", 319),
	focus: pseudoClass(":focus", 320),
	"focus-visible": pseudoClass(":focus-visible", 321),
	"focus-within": pseudoClass(":focus-within", 318),
	active: pseudoClass(":active", 322),
	visited: pseudoClass(":visited", 300),
	disabled: pseudoClass(":disabled", 324),
	enabled: pseudoClass(":enabled", 323),
	checked: pseudoClass(":checked", 304),
	indeterminate: pseudoClass(":indeterminate", 305),
	required: pseudoClass(":required", 309),
	valid: pseudoClass(":valid", 310),
	invalid: pseudoClass(":invalid", 311),
	empty: pseudoClass(":empty", 317),
	// Tier 2, the sibling-position block.
	first: pseudoClass(":first-child", 210),
	last: pseudoClass(":last-child", 211),
	odd: pseudoClass(":nth-child(odd)", 213),
	even: pseudoClass(":nth-child(even)", 214),
	only: pseudoClass(":only-child", 212),
	"first-of-type": pseudoClass(":first-of-type", 215),
	"last-of-type": pseudoClass(":last-of-type", 216),
	"only-of-type": pseudoClass(":only-of-type", 217),
	target: pseudoClass(":target", 301),
	default: pseudoClass(":default", 303),
	optional: pseudoClass(":optional", 308),
	"user-valid": pseudoClass(":user-valid", 312),
	"user-invalid": pseudoClass(":user-invalid", 313),
	"in-range": pseudoClass(":in-range", 314),
	"out-of-range": pseudoClass(":out-of-range", 315),
	"placeholder-shown": pseudoClass(":placeholder-shown", 306),
	autofill: pseudoClass(":autofill", 307),
	"read-only": pseudoClass(":read-only", 316),

	// The pseudo-elements, in the vocabulary's order (PSEUDO_ELEMENTS, above).
	...Object.fromEntries(
		PSEUDO_ELEMENT_VARIANT_NAMES.map((name) => [name, PSEUDO_ELEMENTS[name]] as const),
	),

	// Tier 7 — the environment media queries, above both width tiers — unless the
	// comment says tier 4. Tailwind registers `motion-*`/`contrast-*` below the
	// breakpoints and the rest above them; the split means nothing on its own,
	// and matching it is what makes two engines agree about which rule wins.
	//
	// `dark` is a condition like any other, so its rule follows the base it
	// overrides. Its wrapper here is the `media` strategy's; which condition `dark`
	// and `light` mean is the theme's decision ({@link appearanceVariant}).
	dark: {
		...media(SCHEME_MEDIA.dark, 704),
		forTheme: (theme) => appearanceVariant("dark", theme.darkConfig.variant),
	},
	portrait: media("@media (orientation: portrait)", 700),
	landscape: media("@media (orientation: landscape)", 701),
	print: media("@media print", 707),
	// Tier 4, below the width tiers.
	"motion-safe": media("@media (prefers-reduced-motion: no-preference)", 400),
	"motion-reduce": media("@media (prefers-reduced-motion: reduce)", 401),
	// `light` is RI's own — Tailwind has no such variant — so it takes the slot
	// beside `dark` rather than one Tailwind gave to something else.
	light: {
		...media(SCHEME_MEDIA.light, 705),
		forTheme: (theme) => appearanceVariant("light", theme.darkConfig.variant),
	},
	// Tier 4.
	"contrast-more": media("@media (prefers-contrast: more)", 402),
	"contrast-less": media("@media (prefers-contrast: less)", 403),
	"forced-colors": media("@media (forced-colors: active)", 708),
	"inverted-colors": media("@media (inverted-colors: inverted)", 709),
	"pointer-fine": media("@media (pointer: fine)", 712),
	"pointer-coarse": media("@media (pointer: coarse)", 711),
	"pointer-none": media("@media (pointer: none)", 710),
	"any-pointer-fine": media("@media (any-pointer: fine)", 715),
	"any-pointer-coarse": media("@media (any-pointer: coarse)", 714),
	"any-pointer-none": media("@media (any-pointer: none)", 713),
	noscript: media("@media (scripting: none)", 716),
	starting: { kind: "media", wrapper: STARTING_STYLE_WRAPPER, weight: 706 },

	// Selectors that place the `&` themselves.
	// Tier 3, closing the state block.
	inert: special("&:is([inert], [inert] *)", 325),
	// Tier 7, between `landscape` and `dark`.
	rtl: special('&:where(:dir(rtl), [dir="rtl"], [dir="rtl"] *)', 703),
	ltr: special('&:where(:dir(ltr), [dir="ltr"], [dir="ltr"] *)', 702),
	// Tier 3.
	open: special("&:is([open], :popover-open, :open)", 302),

	// The retargeting variants, in the vocabulary's order (RETARGETING, above).
	...Object.fromEntries(
		RETARGETING_VARIANT_NAMES.map((name) => [name, RETARGETING[name]] as const),
	),
});

/** Each fixed variant resolved once: a shared, frozen answer per name. */
const FIXED_RESOLVED: ReadonlyMap<string, ResolvedVariant> = new Map(
	Object.entries(FIXED_VARIANTS).map(([name, { wrapper, weight }]) => [
		name,
		Object.freeze({ wrapper, order: weightOrder(weight) }),
	]),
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
