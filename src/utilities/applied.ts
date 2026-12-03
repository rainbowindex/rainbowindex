import type { AppliedUtilities } from "../cascade/apply.js";
import { checkAppliedFontWeights } from "./font.js";

/**
 * The utility layer as an applied class list reads it (cascade/apply.ts): a
 * class resolved by `resolve`, the surface's own resolver, and the list checked
 * by {@link checkAppliedFontWeights}, the layer's one check of a list as a
 * whole. The resolver is each surface's to choose — memoized, replaying into a
 * report, bound to a custom body's `@apply` path — and the check is not, so
 * every surface that expands an `@apply` builds its utilities here.
 */
export function appliedUtilities(resolve: AppliedUtilities["resolve"]): AppliedUtilities {
	return { resolve, checkList: checkAppliedFontWeights };
}
