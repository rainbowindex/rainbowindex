/** The rule `space-*` and `divide-*` share: something between children, in either direction. */

import type { UtilityResolver } from "./context.js";
import { multi, single, under, type UtilityResult } from "./result.js";

/**
 * The children space-* and divide-* style: every child but the last.
 *
 * Inside `:where()`, so the rule adds no specificity to the child it lands on,
 * and a class on that child — `mb-8`, `border-0`, `border-blue-500` — still
 * wins over the parent's spacing or divider, as it does in Tailwind. Nested
 * bare, `.space-y-4 > :not(:last-child)` is (0,2,0) and beats all of them.
 */
export const BETWEEN_CHILDREN_SELECTOR = ":where(& > :not(:last-child))";

/**
 * The value part that flips a between-children family: `space-x-reverse`,
 * `divide-y-reverse`.
 *
 * Read by the reading that answers it ({@link reverseReading}) AND by the
 * axis roots' value spaces (spacing.ts, borders.ts), so the flag cannot be
 * resolvable but unlistable.
 */
export const BETWEEN_REVERSE = "reverse";

/** The axis a between-children root runs along: `space-x`, `divide-y`. */
export type BetweenAxis = "x" | "y";

/** The family a between-children root belongs to, named in its reverse flag. */
type BetweenFamily = "space" | "divide";

/** The flag the reverse class sets and both sides read: `--ri-space-x-reverse`. */
function reverseFlag(family: BetweenFamily, axis: BetweenAxis): string {
	return `--ri-${family}-${axis}-reverse`;
}

/**
 * Every child but the last gets `amount` on both sides of the axis, weighted by
 * the family's reverse flag: 0 puts it all on the end side, and 1 — set by
 * `<family>-<axis>-reverse` — on the start side, for a row laid out in reverse.
 * `sides` is the start and end property the family writes (a margin, a border
 * width).
 */
export function betweenChildren(
	family: BetweenFamily,
	axis: BetweenAxis,
	[start, end]: readonly [string, string],
	amount: string,
): UtilityResult {
	const flag = reverseFlag(family, axis);
	return under(
		BETWEEN_CHILDREN_SELECTOR,
		multi(
			[flag, "0"],
			[start, `calc(${amount} * var(${flag}))`],
			[end, `calc(${amount} * calc(1 - var(${flag})))`],
		),
	);
}

/**
 * `<family>-<axis>-reverse`, read on the axis root ahead of its width: the
 * flag {@link betweenChildren} reads, set, and nothing for any other value. The
 * flag has no negative, so `-space-x-reverse` reads nothing here.
 */
export function reverseReading(family: BetweenFamily, axis: BetweenAxis): UtilityResolver {
	const flag = reverseFlag(family, axis);
	return (ctx) =>
		ctx.value === BETWEEN_REVERSE && !ctx.negative
			? under(BETWEEN_CHILDREN_SELECTOR, single(flag, "1"))
			: null;
}
