/**
 * The cascade key a rule takes, for the tests that order rules without
 * compiling them. A test compares two keys (`compareCascadeKeys`), the way the
 * compiler does, rather than restating what each field holds.
 *
 * And the order classes are emitted in, whatever order the compiler is handed
 * them in. A rule is found by the class it is for wherever the class sits in
 * its selector (`hasRuleFor`, scripts/lib/class-rule.mjs), which is where `*:`,
 * a relational variant and `group-[&…]` put it — not by searching the
 * stylesheet text for `.class ` or `.class:`.
 *
 * Every theme is a {@link ThemeSource}, the shipped defaults for none.
 */

import { hasRuleFor } from "../../../scripts/lib/class-rule.mjs";
import {
	type CascadeKey,
	computeCascadeKey,
	type VariantOrder,
} from "../../../src/cascade/ordering.js";
import { isRankedName, rankedOrder } from "../../../src/cascade/variant-tiers.js";
import { FIXED_VARIANTS } from "../../../src/cascade/variants/fixed.js";
import { resolveVariantStack } from "../../../src/cascade/variants.js";
import type { RelationalTest, VariantWrapper } from "../../../src/cascade/wrappers.js";
import { expectInOrder, type Placed } from "../kit/order.js";
import { compileClasses } from "./rules.js";
import { asTheme, type ThemeSource } from "./theme.js";

/**
 * The cascade key of a rule setting `properties` under `variants` against
 * `theme`, each variant placed by the branch that answers it, as every compile
 * places it. A variant nothing answers throws, naming it.
 */
export function cascadeKeyOf(
	properties: readonly string[],
	variants: readonly string[] = [],
	theme: ThemeSource = "",
): CascadeKey {
	const stack = resolveVariantStack(variants, asTheme(theme));
	if (!stack.ok)
		throw new Error(`cascadeKeyOf(): the variant "${stack.unknown}" does not resolve.`);
	const declarations = properties.map((property) => ({ property, value: "x" }));
	return computeCascadeKey({ declarations, nested: [] }, stack.orders);
}

/**
 * One variant's place in the variant order, read out of the cascade key of a
 * rule under that variant alone, whatever branch places it: the widths and
 * the `group-`/`peer-`/`not-` spellings have no row of their own in the table.
 */
export function variantOrderOf(variant: string, theme: ThemeSource = ""): VariantOrder {
	return cascadeKeyOf(["padding"], [variant], theme).variants[0];
}

/**
 * A fixed variant's place, `[tier, rank]`: its name's position in
 * `VARIANT_TIERS` (cascade/variant-tiers.ts). A name no fixed variant has
 * throws, naming it.
 */
export function fixedOrderOf(name: string): VariantOrder {
	if (!Object.hasOwn(FIXED_VARIANTS, name) || !isRankedName(name)) {
		throw new Error(`fixedOrderOf(): "${name}" is no fixed variant.`);
	}
	return rankedOrder(name);
}

/**
 * Where each of `classNames` is emitted when the compiler is handed them as
 * listed: the index of the first rule for the class (`hasRuleFor`), -1 for a
 * class with none — {@link expectInOrder}'s pairs.
 */
export function emittedPositions(classNames: readonly string[], theme: ThemeSource = ""): Placed[] {
	const { rules } = compileClasses(classNames, theme);
	return classNames.map((cls) => [cls, rules.findIndex((rule) => hasRuleFor(rule.selector, cls))]);
}

/**
 * Assert that each class's rule is emitted before the next one's, whatever
 * order the classes are handed to the compiler in: as written, and reversed.
 * A class with no rule fails, named.
 */
export function expectEmittedInOrder(classNames: readonly string[], theme: ThemeSource = ""): void {
	for (const handed of [classNames, [...classNames].reverse()]) {
		const at = new Map(emittedPositions(handed, theme));
		expectInOrder(classNames.map((cls) => [cls, at.get(cls) ?? -1]));
	}
}

// ---------------------------------------------------------------------------
// A wrapper's parts
// ---------------------------------------------------------------------------
// A resolved variant is one of the forms `VariantWrapper` lists, and a test
// that asks one question of any of them — the selector it writes, the at-rule
// it opens — reads it here rather than narrowing the union at every assert.

/** The selector template `wrapper` applies, or undefined for none (or no wrapper). */
export function wrapperSelector(wrapper: VariantWrapper | null): string | undefined {
	return wrapper === null || wrapper.kind === "starting-style" ? undefined : wrapper.selector;
}

/** The at-rule `wrapper` opens, or undefined when it opens none. */
export function atRuleOf(wrapper: VariantWrapper | null): string | undefined {
	return wrapper?.kind === "at-rule" ? wrapper.atRule : undefined;
}

/** The state `wrapper` is, when it is nothing but a state of the element. */
export function stateOf(wrapper: VariantWrapper | null): string | undefined {
	return wrapper?.kind === "state" ? wrapper.state : undefined;
}

/** What a `group-`/`peer-` wrapper tests on its marker, when it opens with the marker. */
export function relationalOf(wrapper: VariantWrapper | null): RelationalTest | undefined {
	return wrapper?.kind === "selector" ? wrapper.relational : undefined;
}
