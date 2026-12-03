/**
 * The cascade key a rule takes, for the tests that order rules without
 * compiling them. A test compares two keys (`compareCascadeKeys`), the way the
 * compiler does, rather than restating what each field holds.
 *
 * And an order stated as a chain. Most ordering facts are "these, in this
 * order": a list of variant stacks whose cascade keys ascend, a list of
 * classes whose rules are emitted one after the other. Written as pairs, a
 * chain of five is four `expect` blocks, each with its own failure label;
 * written once here, a chain is a list, and the failure names the first pair
 * out of order. A rule is found by the class it is for wherever the class
 * sits in its selector (`hasRuleFor`, scripts/lib/class-rule.mjs), which is
 * where `*:`, a relational variant and `group-[&…]` put it — not by searching
 * the stylesheet text for `.class ` or `.class:`.
 */

import { expect } from "vitest";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { type CascadeKey, computeCascadeKey } from "../../src/cascade/ordering.js";
import { resolveVariantStack } from "../../src/cascade/variants.js";
import type { RelationalTest, VariantWrapper } from "../../src/cascade/wrappers.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { compileClasses } from "./rules.js";
import { defaultTheme } from "./theme.js";

/**
 * The cascade key of a rule setting `properties` under `variants` against
 * `theme`, each variant placed by the branch that answers it, as every compile
 * places it. A variant nothing answers throws, naming it.
 */
export function cascadeKeyOf(
	properties: readonly string[],
	variants: readonly string[] = [],
	theme: ResolvedTheme = defaultTheme(),
): CascadeKey {
	const stack = resolveVariantStack(variants, theme);
	if (!stack.ok)
		throw new Error(`cascadeKeyOf(): the variant "${stack.unknown}" does not resolve.`);
	const declarations = properties.map((property) => ({ property, value: "x" }));
	return computeCascadeKey({ declarations, nested: [] }, stack.orders);
}

/**
 * Assert that `items` ascend under `compare`: each strictly before the next.
 * `label` names an item in the failure message.
 */
export function expectAscending<T>(
	items: readonly T[],
	compare: (a: T, b: T) => number,
	label: (item: T) => string = String,
): void {
	const outOfOrder: string[] = [];
	for (let i = 1; i < items.length; i++) {
		if (!(compare(items[i - 1], items[i]) < 0)) {
			outOfOrder.push(`${label(items[i - 1])} is not before ${label(items[i])}`);
		}
	}
	expect(outOfOrder).toEqual([]);
}

/** The index of the first rule of `rules` that is for `cls`, or -1. */
function ruleIndexOf(rules: readonly { readonly selector: string }[], cls: string): number {
	return rules.findIndex((rule) => hasRuleFor(rule.selector, cls));
}

/**
 * Assert that each class's rule is emitted before the next one's, whatever
 * order the classes are handed to the compiler in: as written, and reversed.
 */
export function expectEmittedInOrder(
	classNames: readonly string[],
	theme: ResolvedTheme | string,
): void {
	for (const input of [classNames, [...classNames].reverse()]) {
		const { rules } = compileClasses(input, theme);
		const positions = classNames.map((cls) => ruleIndexOf(rules, cls));
		const missing = classNames.filter((_, i) => positions[i] === -1);
		expect(missing, `no rule for ${missing.join(" ")}`).toEqual([]);
		expectAscending(
			classNames.map((cls, i) => [cls, positions[i]] as const),
			(a, b) => a[1] - b[1],
			([cls]) => cls,
		);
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
