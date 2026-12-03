/**
 * What a utility resolver is asked and answers — the parsed class, a custom
 * `@utility` body's tree, the declarations — and the tiny constructors of an
 * answer.
 *
 * The contract between the utility layer and the cascade: the cascade is handed
 * what a resolver read and answered, so it names these types, and this module
 * stands below it in the layer order (`utilities/result`,
 * __tests__/core/layering.test.ts). It reads only the class grammar.
 *
 * Below the families and the dispatch index (which imports every family), so a
 * family never imports its own aggregator: a family ↔ index cycle would let
 * modules observe partially initialized exports. So are context.ts, between.ts and
 * slots.ts.
 */

import type { ArbitraryParts } from "../vocabulary/arbitrary.js";

export interface CSSDeclaration {
	property: string;
	value: string;
	/**
	 * `!important`, held apart from the value: written in a custom `@utility`
	 * body, or carried by a class written with `!` (`p-4!`), which marks every
	 * declaration it emits (cascade/resolve-class.ts). The stylesheet writers
	 * render it from here alone, so a declaration is important once, however
	 * many of those reasons apply.
	 */
	important?: true;
}

/**
 * A level of a class's output: a utility's result, a placed level, a nested block.
 * Walked by cascade/tree.ts.
 */
export interface DeclarationTree {
	/**
	 * What the level declares. On a result, the merge reads these as the properties
	 * the class sets wherever they land, which is why a child selector is a field
	 * beside them rather than a nested block.
	 */
	declarations: CSSDeclaration[];
	/** The blocks nested under it: on a result, a custom `@utility` body's. */
	nested: UtilityNestedBlock[];
}

/**
 * A nested rule block: one a custom @utility body nests, or one a class is
 * placed under (`placeUnderBranch`, cascade/wrappers.ts). `selector` is the
 * prelude verbatim (a nested selector like `&:focus-visible` or an at-rule like
 * `@media (min-width: 600px)`); every surface emits it with native CSS nesting
 * so the browser applies standard nesting semantics.
 */
export interface UtilityNestedBlock extends DeclarationTree {
	selector: string;
}

/**
 * What a utility resolver answers: declarations on the element, with the
 * blocks a custom `@utility` body nests beneath them — or a built-in's
 * declarations under a nested selector of its own instead of the rule itself
 * ({@link BETWEEN_CHILDREN_SELECTOR}, `&::placeholder`), which nests nothing.
 * The selector becomes a nested block in `placeUnderBranch`
 * (cascade/wrappers.ts), or, for a stylesheet `@apply`'s class with no
 * variant, the selector of a rule beside the `@apply`'s rule
 * (cascade/apply-plan.ts), so no printer reads the field.
 */
export type UtilityResult =
	| (DeclarationTree & { readonly nestedSelector?: undefined })
	| {
			declarations: CSSDeclaration[];
			nested: [];
			readonly nestedSelector: string;
	  };

/**
 * The empty value part: the bare root itself (`ring`, `grayscale`).
 *
 * A ladder whose root answers a name with no value lists this among its
 * keywords, and a `staticTable` family writes the bare root as its `""` name;
 * enumerate.ts joins it onto the root and so offers the bare class — the one
 * spelling the enumeration has for "no value". A resolver asks `ctx.bare`.
 */
export const BARE_VALUE = "";

export function single(property: string, value: string): UtilityResult {
	return { declarations: [{ property, value }], nested: [] };
}

export function multi(...pairs: Array<[string, string]>): UtilityResult {
	return {
		declarations: pairs.map(([property, value]) => ({ property, value })),
		nested: [],
	};
}

/**
 * A built-in's declarations, written under a nested selector of its own
 * ({@link UtilityResult.nestedSelector}) rather than on the element: the
 * children between which a space or a divider goes, a placeholder's text.
 */
export function under(selector: string, { declarations }: UtilityResult): UtilityResult {
	return { declarations, nested: [], nestedSelector: selector };
}

/**
 * Where a reading's value lands: one property, or a builder for a family that
 * writes several declarations around it — a slot and the chain that reads it, a
 * colour multiplied by an alpha slot. A ladder states one (`Ladder.property`),
 * and so does a row's colour (`ColorTarget.property`, roots/types.ts).
 */
export type Lands = string | ((value: string) => UtilityResult);

/** `value` written where `lands` says. */
export function land(lands: Lands, value: string): UtilityResult {
	return typeof lands === "string" ? single(lands, value) : lands(value);
}

/** The same value on every property of a family's side (`px` → both inline sides). */
export function onEach(properties: readonly string[], value: string): UtilityResult {
	return { declarations: properties.map((property) => ({ property, value })), nested: [] };
}

/** A class as the parser reads it (parser.ts' `parseUtility`). */
export interface ParsedUtility {
	/** Original class string before parsing */
	raw: string;
	/** Variant prefixes in order, e.g. ["hover"], ["sm", "hover"] */
	variants: string[];
	/**
	 * The class as written up to and including its last variant's `:` —
	 * `sm:hover:` in `sm:hover:p-4!`, "" with no variant. Sliced where the
	 * parser cut the variants, so a colon inside an arbitrary variant
	 * (`[&:hover]:flex`) is part of it rather than the end of it.
	 */
	variantPrefix: string;
	/**
	 * The class as written past {@link variantPrefix} and its `!`: what the
	 * utility resolver was handed, sign and `-physical-` infix included —
	 * `-mt-4` in `md:-mt-4!`. {@link name} is the same class normalized.
	 */
	base: string;
	/** The utility name (everything before the value separator), e.g. "bg", "p", "text" */
	utility: string;
	/** What follows the longest root the name starts with, or the bracket after its first `-[`: `red-500` in `bg-red-500`, `[13px]` in `p-[13px]`, null for `flex`. */
	value: string | null;
	/**
	 * The class past its variants, `!`, sign and `-physical-` infix, as the
	 * parser reads it: {@link utility} and {@link value} joined where they were
	 * split, so `bg-(--x)` is `bg-[var(--x)]` and `bg-[color:red]/50` is
	 * `bg-[red]/50`. What the resolver dispatches on — the name decides the
	 * root, not where it was split — so no reader puts the two back together.
	 */
	name: string;
	/** Whether !important is applied */
	important: boolean;
	/** Whether the -physical- infix is present */
	physical: boolean;
	/** Whether the utility is negative (prefixed with -) */
	negative: boolean;
	/** When the class is an arbitrary property like [color:red] */
	arbitraryProperty: { property: string; value: string } | null;
	/**
	 * The value's arbitrary split: the type hint (the `length` in
	 * `border-[length:1rem]` or `border-(length:--w)/7`), the value as written, the
	 * `/modifier`, and whether it names nothing (vocabulary/arbitrary.ts
	 * `arbitraryParts`). Null for a named value, which is how a reader tells the
	 * two apart.
	 *
	 * The parser takes the hint off {@link value} in every spelling, so a reader
	 * past the parser finds it here alone. When set, it decides the reading:
	 * `border-[length:var(--x)]` is a width however the value looks.
	 */
	parts: ArbitraryParts | null;
}

/**
 * One statement at a body level, in source order: a declaration, or the class
 * list of one `@apply`, each class parsed. Kept in one list so an applied class
 * expands where it was written — `@apply p-4; padding-top: 0` keeps the
 * author's override. Parsed here, once per body, because the tree is cached
 * per utility while the body expands once per class that wears it.
 */
export type CustomUtilityStatement =
	| { readonly kind: "declaration"; readonly declaration: CSSDeclaration }
	| { readonly kind: "apply"; readonly classes: readonly ParsedUtility[] };

/** One level of a parsed custom-utility body: its statements, plus nested
 *  rule/at-rule blocks. `selector` is "" at the root. */
export interface CustomUtilityBodyNode {
	readonly selector: string;
	readonly statements: readonly CustomUtilityStatement[];
	readonly nested: readonly CustomUtilityBodyNode[];
}
