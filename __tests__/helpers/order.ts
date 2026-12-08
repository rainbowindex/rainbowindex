/**
 * An order, asserted as one: "these come in this order" is a list, and the
 * failure names what is missing and what is out of place.
 *
 * Written as pairs — `expect(indexOf(a)).toBeLessThan(indexOf(b))` — a chain
 * of five is four assertions, and each holds when `a` is absent, since -1 is
 * before every position: an order assertion passes on text it is not about.
 * Here a missing item fails by name, before any order is compared.
 */

import { expect } from "vitest";

/** One item and where it was found: its label, and its position, -1 for nowhere. */
export type Placed = readonly [label: string, position: number];

/**
 * That each of `at` was found, and that their positions ascend in the order
 * listed: a missing item fails, named, as an inversion does.
 *
 *     expectInOrder(classes.map((cls) => [cls, rules.findIndex((r) => hasRuleFor(r.selector, cls))]));
 *
 * Or that each of `needles` is in `text`, in the order listed: the same
 * assertion over each needle's first index in the text.
 *
 *     expectInOrder(css, [".a", ".b", "@media"]);
 */
export function expectInOrder(at: readonly Placed[]): void;
export function expectInOrder(text: string, needles: readonly string[]): void;
export function expectInOrder(
	within: string | readonly Placed[],
	needles: readonly string[] = [],
): void {
	const at: readonly Placed[] =
		typeof within === "string"
			? needles.map((needle) => [needle, within.indexOf(needle)] as const)
			: within;
	const missing = at.filter(([, position]) => position < 0).map(([label]) => label);
	expect(missing, typeof within === "string" ? "not in the text" : "not found").toEqual([]);
	expect(
		[...at].sort((a, b) => a[1] - b[1]).map(([label]) => label),
		"found, out of order",
	).toEqual(at.map(([label]) => label));
}

/**
 * Assert that `items` ascend under `compare`: each strictly before the next.
 * `label` names an item in the failure message. For an order that is a
 * comparison rather than positions — two cascade keys, say.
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
