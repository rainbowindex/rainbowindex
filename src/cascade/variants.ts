/**
 * Variant resolution — maps variant names to CSS wrappers, and each wrapper to
 * the place its rule takes in the cascade.
 *
 * Handles pseudo-classes, pseudo-elements, media queries, responsive breakpoints,
 * container queries, data/aria attributes, :has()/:not(), arbitrary variants,
 * and custom variants.
 *
 * A name spelled as a variant can be ({@link isVariantSpelling}) is looked up
 * in one order: an arbitrary `[…]`, a width (cascade/width.ts), a fixed name
 * (variants/fixed.ts), a prefix family (variants/families.ts), and last the
 * project's own `@custom` variants.
 * `in-range` also reads as a prefix family, and the fixed table answers it first.
 *
 * Whichever branch answers a name also places its rule in the cascade: what a
 * resolution returns is the wrapper AND its order (cascade/ordering.ts). So a
 * `@custom` declaration wins only a name the built-ins leave alone, and sorts
 * with the unknowns where it does: `@custom not-touch` is the project's own, but
 * `@custom data-fancy` changes nothing — the data-attribute family answers
 * every suffix — and its rule sorts with `data-*`, where the rule the engine
 * emits belongs. Such a declaration is reported where it is declared, and
 * skipped ({@link isBuiltInVariant}, RI-1017).
 *
 * The `variants/` files hold each of those answers, the `@custom` compiler
 * (variants/custom.ts) and the listing of every variant a theme resolves
 * (variants/listing.ts), which reads the resolution here.
 */

import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { CC_BRACKET_OPEN } from "../chars.js";
import { CSS_NAME_CHARS, CSS_NAME_CLASS } from "../css/names.js";
import { perThemeCache, weakMemo } from "../memo.js";
import { bracketClose, isBracketed } from "../vocabulary/grammar.js";
import { RELATIONAL_NAME_SRC } from "../vocabulary/markers.js";
import { UNKNOWN_VARIANT_ORDER, type VariantOrder } from "./ordering.js";
import { compileCustomVariant } from "./variants/custom.js";
import { type InnerResolver, PREFIX_FAMILIES } from "./variants/families.js";
import { resolveFixed } from "./variants/fixed.js";
import { readArbitraryVariant } from "../vocabulary/selector-text.js";
import { resolveWidthVariant } from "./width.js";
import {
	atRuleWrapper,
	authoredSelector,
	keepsTheElement,
	type ResolvedVariant,
	type VariantWrapper,
} from "./wrappers.js";

// ---------------------------------------------------------------------------
// Arbitrary variants
// ---------------------------------------------------------------------------

/**
 * Resolve an arbitrary variant like `[&_p]`, `[&>*]`, or `[@media(width>=123px)]`:
 * an at-rule around the rule, or the selector its text puts the rule under
 * (vocabulary/selector-text.ts, `readArbitraryVariant`) — the author's own `&`,
 * `& >div` for a leading combinator, `&:is(.active)` for a plain selector. An
 * `&` in a quoted string is text, and places nothing.
 */
function resolveArbitraryVariant(variant: string): VariantWrapper | null {
	const read = readArbitraryVariant(variant);
	if (read === null) return null;
	return "atRule" in read ? atRuleWrapper(read.atRule) : authoredSelector(read.selector);
}

// ---------------------------------------------------------------------------
// Custom variants
// ---------------------------------------------------------------------------

/**
 * A theme's `@custom` variants by name, compiled once per theme object (see
 * `keptThemeAnalysis` for why that is sound).
 *
 * A declaration {@link compileCustomVariant} refuses is left out, and a class
 * using it is reported as an unknown variant: the directive never writes one into
 * a theme, so that is a theme built by hand. A later declaration of a name
 * replaces an earlier one, as it does for every directive.
 */
const customVariantsOf = weakMemo((theme: ResolvedTheme): ReadonlyMap<string, ResolvedVariant> => {
	const compiled = new Map<string, ResolvedVariant>();
	for (const cv of theme.customVariants) {
		const result = compileCustomVariant(cv);
		// RI cannot know what a project's own variant tests, so its rule goes where
		// every unknown variant goes.
		if ("wrapper" in result) {
			compiled.set(cv.name, { wrapper: result.wrapper, order: UNKNOWN_VARIANT_ORDER });
		}
	}
	return compiled;
});

/** The names of a theme's `@custom` variants that compile. */
export function customVariantNames(theme: ResolvedTheme): Iterable<string> {
	return customVariantsOf(theme).keys();
}

/**
 * The names of a theme's `@custom` variants that move the rule off the element
 * the class is written on ({@link keepsTheElement}): `@custom kids { & > * {
 * @slot; } }`. The snapshot carries them to `ri()`, which keeps them in their
 * place in a stack as it keeps `*` (engine/theme-snapshot.ts).
 */
export function movingCustomVariants(theme: ResolvedTheme): string[] {
	return [...customVariantsOf(theme)].flatMap(([name, { wrapper }]) =>
		keepsTheElement(wrapper) ? [] : [name],
	);
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * How deep a variant may nest inside another. Every prefix consumes at least
 * one character, so recursion terminates on its own; this only bounds the
 * pathological `not-not-not-…` case before it costs anything.
 */
const MAX_VARIANT_NESTING = 6;

/**
 * What the built-ins say about a name: a width, a fixed name, then the one prefix
 * family it opens with. A family reads what follows its prefix as a variant in
 * its own right, so `group-thing` is the built-in `group-` test of a `@custom
 * thing` wherever that is declared.
 */
function resolveBuiltInVariant(
	variant: string,
	theme: ResolvedTheme,
	depth: number,
): ResolvedVariant | null {
	const resolved = resolveWidthVariant(variant, theme) ?? resolveFixed(variant, theme);
	if (resolved !== null) return resolved;
	const family = PREFIX_FAMILIES.find(({ prefix }) => variant.startsWith(prefix));
	if (family === undefined) return null;
	const inner: InnerResolver = (v) =>
		depth >= MAX_VARIANT_NESTING ? null : resolveUncached(v, theme, depth + 1);
	return family.resolve(variant.slice(family.prefix.length), inner);
}

/**
 * A name the built-ins leave alone is the project's `@custom`. A family's no can
 * mean a `[` or a `/` it could not read, which no `@custom` name can hold
 * (`CUSTOM_VARIANT_NAME_RE`, directives/custom.ts), so asking a `@custom` after
 * one finds nothing.
 */
function resolveUncached(
	variant: string,
	theme: ResolvedTheme,
	depth: number,
): ResolvedVariant | null {
	if (isBracketed(variant)) {
		const wrapper = resolveArbitraryVariant(variant);
		return wrapper === null ? null : { wrapper, order: UNKNOWN_VARIANT_ORDER };
	}
	return (
		resolveBuiltInVariant(variant, theme, depth) ?? customVariantsOf(theme).get(variant) ?? null
	);
}

/**
 * Whether a built-in variant answers `name` in `theme`, so that a `@custom` of
 * that name is never asked — `open`, a breakpoint the theme declares,
 * `data-fancy`, which the attribute family answers whatever follows it. The
 * question the resolver asks before it reads a declaration, asked of the
 * declaration (directives/custom.ts, RI-1017).
 */
export function isBuiltInVariant(name: string, theme: ResolvedTheme): boolean {
	return resolveBuiltInVariant(name, theme, 0) !== null;
}

/** Per-theme answers, misses included. */
const RESOLVED_MEMO_CAP = 10_000;
const resolvedByTheme = perThemeCache<ResolvedTheme, string, ResolvedVariant | null>(
	RESOLVED_MEMO_CAP,
);

/**
 * The name before a variant's bracket: `data`, `group-hover`, `nth-last`.
 *
 * Its characters are {@link CSS_NAME_CLASS}, the one name set, because two
 * directives name a variant rather than a class family: an `@breakpoint` key and
 * an `@custom` name. Every name those directives accept — `café`, and the `a_b`
 * RI-1017 allows — is then a variant a class can reach. A leading `-` is out,
 * so a negative utility is never read as a variant name.
 */
const VARIANT_NAME_RE = new RegExp(`^[_${CSS_NAME_CHARS}]${CSS_NAME_CLASS}*$`, "u");

/** The `/name` suffix of a named group (`group-hover/item`, `group-[[x]]/item`): the anchor a marker names. */
const VARIANT_MODIFIER_RE = new RegExp(`^/${RELATIONAL_NAME_SRC}$`, "u");

/**
 * Whether `s` is spelled as a variant can be: arbitrary (one bracket, closed at
 * its end), `@`-prefixed, `*`/`**`, or a name with an optional bracket and an
 * optional named-group suffix.
 */
function isVariantSpelling(s: string): boolean {
	if (!s) return false;
	if (s.charCodeAt(0) === CC_BRACKET_OPEN) return bracketClose(s, 0) === s.length - 1;
	if (s.startsWith("@")) return true;
	if (s === "*" || s === "**") return true;
	let name = s;
	let tail = "";
	const bracketStart = s.indexOf("[");
	if (bracketStart !== -1) {
		const bracketEnd = bracketClose(s, bracketStart);
		if (bracketEnd === -1) return false;
		name = s.slice(0, bracketStart);
		tail = s.slice(bracketEnd + 1);
	} else {
		// No bracket: the only tail a variant may carry is a named group's
		// `/item`, which the name pattern alone would reject.
		const slash = s.indexOf("/");
		if (slash !== -1) {
			name = s.slice(0, slash);
			tail = s.slice(slash);
		}
	}
	return VARIANT_NAME_RE.test(name) && (tail === "" || VARIANT_MODIFIER_RE.test(tail));
}

/**
 * The class grammar cuts a variant at its colon however it is spelled
 * (`findVariantColon`), so a spelling no variant can have ({@link isVariantSpelling}: `group-*`, `group-hover/`, a bracket that
 * never closes) is refused here, before anything reads it, and the class is
 * reported for its unknown variant (RI-1004) instead of vanishing as one
 * unknown utility.
 */
function resolveEntry(variant: string, theme: ResolvedTheme): ResolvedVariant | null {
	if (!isVariantSpelling(variant)) return null;
	return resolvedByTheme(theme).getOrCreate(variant, () => resolveUncached(variant, theme, 0));
}

/** Resolve a variant name to its CSS wrapper, or null when nothing answers it. Memoized per theme. */
export function resolveVariant(variant: string, theme: ResolvedTheme): VariantWrapper | null {
	return resolveEntry(variant, theme)?.wrapper ?? null;
}

/** A class's variants resolved, outermost first, or the first one nothing answers. */
export type VariantStack =
	| {
			readonly ok: true;
			readonly wrappers: readonly VariantWrapper[];
			/** Each variant's place in the cascade, for `computeCascadeKey`. */
			readonly orders: readonly VariantOrder[];
	  }
	| { readonly ok: false; readonly unknown: string };

/**
 * Resolve every variant a class carries, the step each surface that compiles a
 * class takes before it wraps one. The first variant that does not resolve ends
 * it, and the caller reports that one (RI-1004).
 */
export function resolveVariantStack(
	variants: readonly string[],
	theme: ResolvedTheme,
): VariantStack {
	const wrappers: VariantWrapper[] = [];
	const orders: VariantOrder[] = [];
	for (const variant of variants) {
		const entry = resolveEntry(variant, theme);
		if (entry === null) return { ok: false, unknown: variant };
		wrappers.push(entry.wrapper);
		orders.push(entry.order);
	}
	return { ok: true, wrappers, orders };
}
