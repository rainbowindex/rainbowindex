/**
 * The utility layer as an applied class list reads it: a class resolved by the
 * surface's own resolver, and the list checked by every check the layer makes
 * of a list as a whole.
 */

import type { AppliedUtilities } from "../cascade/apply.js";
import { checkAppliedFontWeights } from "./font.js";

/**
 * The layer's checks of an applied class list as a whole, each run on every
 * list: a family and a weight named side by side. A check added is one entry.
 */
const LIST_CHECKS: readonly AppliedUtilities["checkList"][] = [checkAppliedFontWeights];

/** Every {@link LIST_CHECKS} entry, run on one list. */
const checkList: AppliedUtilities["checkList"] = (classes, theme, report) => {
	for (const check of LIST_CHECKS) check(classes, theme, report);
};

/**
 * The applied-list port of a surface that resolves classes with `resolve`. The
 * resolver is each surface's to choose — memoized, replaying into a report,
 * bound to a custom body's place in the `@apply` graph — and the checks are
 * not, so every surface that expands an `@apply` builds its utilities here.
 */
export function appliedUtilities(resolve: AppliedUtilities["resolve"]): AppliedUtilities {
	return { resolve, checkList };
}
