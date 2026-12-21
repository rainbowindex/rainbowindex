/**
 * Cascade ordering — where each rule goes in the emitted CSS.
 *
 * Utility rules share a specificity, so between two that both match, the later
 * one wins: this order IS the cascade. What it means is the stable contract
 * (docs/stability.md): a shorthand before its longhands, so `p-4 pt-8` refines
 * rather than resets; and a variant after its base, so `text-white
 * dark:text-black` flips in dark mode.
 *
 * A rule's position is its {@link CascadeKey}, compared field by field
 * ({@link compareCascadeKeys}); no number stands for it, so nothing bounds how
 * many variants it compares or how long a width it orders. The call sites break
 * what is left by selector, which then only decides between rules that set the
 * same properties under the same conditions — a genuine conflict with no right
 * answer.
 */

import { compareCodeUnits } from "../text.js";
import { GROUPED_PROPERTIES, PROPERTY_GROUPS } from "./property-groups.js";
import type { DeclarationTree } from "../utilities/result.js";
import { forEachDeclaration } from "./tree.js";
import type { WidthCondition } from "./width.js";
import { rankedOrder, tierIndex } from "./variant-tiers.js";

// ---------------------------------------------------------------------------
// The variant order
// ---------------------------------------------------------------------------

/**
 * Every variant takes one place in a single order, its {@link VariantOrder}:
 * its tier, then its rank inside the tier. The order is written once, as data —
 * `VARIANT_TIERS` in cascade/variant-tiers.ts, which says why its tiers
 * stand where they do — and a variant's place is its position there
 * ({@link rankedOrder}). A fixed variant is placed by its name and a prefix
 * family by its prefix, each by the code that resolves it: the order is part of
 * what resolving a variant returns, never re-derived from its name afterwards.
 *
 * Two kinds of tier the table cannot enumerate, so it names them and the code
 * here ranks them. A width variant's tier is fixed but its rank is the length
 * itself ({@link widthOrder}). A `not-`/`group-`/`peer-` spelling's place is
 * its block in the relational tier followed by the whole order of the variant
 * it compounds ({@link relationalOrder}).
 *
 * **A stack is ordered by its heaviest variant, not by a sum.** `dark:hover:`
 * is a `dark:` rule that also wants :hover, so it sits with the other `dark:`
 * rules; `sm:hover:` sits with the other `sm:` rules, below every `dark:` one.
 * Two stacks that agree there are separated by their second heaviest, and after
 * that by their third, and so on down every variant they carry (see
 * {@link CascadeKey}).
 *
 * The widths are the one place RI keeps its own order where Tailwind has
 * another: Tailwind's width comparator reads a length's *unit letters* before
 * its number, so every `min-[700px]:` sorts before every rem-spelled breakpoint
 * whatever the two lengths are. RI normalises px, em and rem to pixels and
 * orders by the result, which is what docs/class-syntax.md promises and the
 * useful half of the pair: where the units match the two agree, and
 * `min-[44rem]:` lands between `sm:` and `md:` under both.
 */

/**
 * A variant's place in the variant order: its tier, then its rank inside the
 * tier, compared element by element ({@link compareVariantOrders}). A width's
 * rank is its half and then its length ({@link widthOrder}); a compound
 * spelling's is its block followed by the whole order of the variant it
 * compounds. Lower emits earlier. Every element is a finite number.
 */
export type VariantOrder = readonly number[];

const VIEWPORT_WIDTH_TIER = tierIndex("viewport width");
const CONTAINER_WIDTH_TIER = tierIndex("container width");

/**
 * The three spellings that compound another variant, each a block of the
 * relational tier. Their order is the table's, which ranks their prefixes:
 * every `not-*` rule, then every `group-*`, then every `peer-*`.
 */
export type RelationalBlock = "not" | "group" | "peer";

/** Negative when `a` emits before `b`, positive after, 0 when they take one place. */
export function compareVariantOrders(a: VariantOrder, b: VariantOrder): number {
	return compareSequences(a, b, (x, y) => x - y);
}

/**
 * Two sequences compared element by element, the first difference deciding,
 * and a sequence that runs out first sorting first — what a missing element
 * is: no tier, no rank, no variant.
 */
function compareSequences<T>(
	a: readonly T[],
	b: readonly T[],
	compare: (x: T, y: T) => number,
): number {
	const length = Math.min(a.length, b.length);
	for (let i = 0; i < length; i++) {
		const order = compare(a[i], b[i]);
		if (order !== 0) return order;
	}
	return a.length - b.length;
}

/**
 * Where a variant RI has no place for goes: an arbitrary selector, and a
 * project's own `@custom` variant, whose meaning RI cannot know. The last
 * tier, all of it one place.
 */
export const UNKNOWN_VARIANT_ORDER: VariantOrder = Object.freeze([tierIndex("unknown"), 0]);

/**
 * A width condition's order: its width tier, its half, then its length, to the
 * whole pixel (`WidthCondition.px`, read where the length is parsed).
 *
 * Every `max-` query takes the lower half and every min-width query (the bare
 * breakpoint and `min-`) the upper one, so within a width tier the `max-` ones
 * come first, as they do in Tailwind. Within a half the order is the one that
 * lets the narrower condition win where both match: `max-xl` matches wherever
 * `max-lg` does, so the wider `max-` sorts first; `lg` matches wherever `xl`
 * does, so the wider min-width sorts last. This is what docs/class-syntax.md
 * promises. A length with no px value (`50vw`) sorts after every length that
 * has one, within its half, and all of them take one place: nothing orders one
 * against another. A `max-` length under a pixel, which no viewport is narrower
 * than, takes the 1px place.
 *
 * The element after the half says which of those it is, so every element stays
 * a finite number for {@link compareVariantOrders} to subtract.
 */
export function widthOrder({ container, test, px }: WidthCondition): VariantOrder {
	const tier = container === null ? VIEWPORT_WIDTH_TIER : CONTAINER_WIDTH_TIER;
	const half = test === "<" ? 0 : 1;
	if (px === null) return [tier, half, 1];
	return [tier, half, 0, test === "<" ? -Math.max(Math.round(px), 1) : Math.round(px)];
}

/**
 * A `not-`/`group-`/`peer-` spelling's order: its block's place in the
 * relational tier, then the whole order of the variant it compounds — `hover`
 * for `group-hover/item`, the unknown order for an arbitrary `[.x]`.
 *
 * Tailwind ranks these three as blocks — every `not-*`, then every `group-*`,
 * then every `peer-*` — and inside a block by the compounded variant's own
 * order, so `group-disabled:` follows `group-hover:` just as `disabled:`
 * follows `hover:`, `not-sm:` precedes `not-min-[700px]:` just as `sm:`
 * precedes `min-[700px]:`, and `group-[.sel]:` closes the block because an
 * arbitrary selector is an unknown variant.
 *
 * The resolver branch that compounds calls this, with the order its inner
 * resolution returned, so the name is never read a second time to place it.
 */
export function relationalOrder(block: RelationalBlock, innerOrder: VariantOrder): VariantOrder {
	return [...rankedOrder(`${block}-`), ...innerOrder];
}

// ---------------------------------------------------------------------------
// Cascade keys
// ---------------------------------------------------------------------------

/**
 * The group of a property the table does not name — an arbitrary property's,
 * or a custom utility's own — after every group it does, so such a rule sorts
 * after the built-in utilities. No built-in utility lands here: the table names
 * every property one emits (cascade/property-groups.ts).
 */
const DEFAULT_PROPERTY_GROUP = GROUPED_PROPERTIES.length;

/**
 * Where a rule sits in the cascade: the fields {@link compareCascadeKeys}
 * compares, in the order it compares them. Lower emits earlier.
 */
export interface CascadeKey {
	/**
	 * The orders of the variants wrapped around the rule, heaviest first —
	 * every one of them, compared one by one, so a stack that agrees with
	 * another on its heaviest variant is separated by its next, and a stack
	 * that runs out first sorts first: `focus:` before `focus:hover:`, which
	 * carries `focus:`'s place and everything `focus:` asks for, so it has to
	 * land after it. This is what makes the key agree with Tailwind on every
	 * stack, outside the width-unit difference docs/class-syntax.md documents.
	 */
	readonly variants: readonly VariantOrder[];
	/** The lowest property group the rule sets, compared next. */
	readonly group: number;
	/**
	 * How many property groups it sets, and then how many declarations it
	 * emits: of two rules that agree on everything above, the one that sets more
	 * comes first. That is what keeps a shorthand ahead of what it covers when
	 * the lowest group alone cannot: `sr-only` and `fixed` both start at
	 * `position`, and `rounded-l` and `rounded-bl` are both corner radii.
	 */
	readonly groups: number;
	readonly declarations: number;
}

/** Negative when `a` emits before `b`, positive after, 0 when only the selector can decide. */
export function compareCascadeKeys(a: CascadeKey, b: CascadeKey): number {
	return (
		compareSequences(a.variants, b.variants, compareVariantOrders) ||
		a.group - b.group ||
		b.groups - a.groups ||
		b.declarations - a.declarations
	);
}

/**
 * What the emitted order reads of a rule: its cascade key, and its selector,
 * which breaks a tie. A class's compile memo entry is one (engine/class-entry.ts).
 */
export interface OrderedRule {
	readonly order: CascadeKey;
	readonly rule: { readonly selector: string };
}

/**
 * The order rules are emitted in: by cascade key, then by selector, code point
 * by code point, so the order classes were scanned or listed in never reaches
 * the output. What it leaves equal — the same key and the same selector — is
 * one class, or two rules no order can tell apart.
 */
export function compareRules(a: OrderedRule, b: OrderedRule): number {
	return compareCascadeKeys(a.order, b.order) || compareCodeUnits(a.rule.selector, b.rule.selector);
}

/**
 * Compute a rule's cascade key from every declaration it emits and the orders
 * of the variants wrapped around it, which resolving them returned
 * (`resolveVariantStack` in cascade/variants.ts).
 *
 * The property part reads the whole declaration set, not the first
 * declaration: `truncate` (overflow, text-overflow, white-space) has to come
 * before `whitespace-normal`, which it covers, however its declarations happen
 * to be listed.
 */
export function computeCascadeKey(
	rule: DeclarationTree,
	variantOrders: readonly VariantOrder[],
): CascadeKey {
	const groups = new Set<number>();
	let declarations = 0;
	let group = Number.POSITIVE_INFINITY;
	// Nested blocks included: a custom utility's are part of its rule.
	forEachDeclaration(rule, ({ property }) => {
		declarations++;
		const own = PROPERTY_GROUPS[property] ?? DEFAULT_PROPERTY_GROUP;
		groups.add(own);
		if (own < group) group = own;
	});
	return {
		variants: [...variantOrders].sort((a, b) => compareVariantOrders(b, a)),
		group: groups.size === 0 ? DEFAULT_PROPERTY_GROUP : group,
		groups: groups.size,
		declarations,
	};
}
