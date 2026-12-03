/**
 * Every built-in static class — a whole name with fixed declarations — in one
 * table, and the one resolver that reads it.
 *
 * Each family keeps its statics beside its resolvers, as keyword families and a
 * few irregular entries (utilities/static-table.ts, `staticTable`), and states
 * them on its registration (`Family.statics`, utilities/roots/types.ts); this is
 * where they meet. The parser reads the names from here to keep a static whole, the
 * enumeration offers them, and `scripts/generate-claims.mjs` derives the
 * merge's claim for each.
 *
 * Where a static is looked up is part of its meaning, because a family's
 * functional reading can answer the same name: `bg-fixed` is a theme colour
 * called `fixed` before it is `background-attachment`, while `text-center` is
 * the alignment before it is a theme size called `center`. The dispatch asks
 * {@link lookupStatic} first on every root that does not say otherwise, and the
 * rows that say otherwise (utilities/roots/) are the colour-first roots.
 */

import type { UtilityContext } from "./context.js";
import type { UtilityResult } from "./result.js";
import { FAMILIES } from "./roots/index.js";
import type { StaticTable } from "./static-table.js";

/** Every family's table. No name is in two, so their order decides nothing. */
const TABLES: readonly StaticTable[] = FAMILIES.flatMap(({ statics }) =>
	statics === undefined ? [] : [statics],
);

/** Null prototype: the lookup runs on names from markup, and `constructor` is
 *  not a class. */
const STATICS: Readonly<Record<string, UtilityResult>> = Object.freeze(
	Object.assign(Object.create(null), ...TABLES),
);

/** Every static class name, in table order. */
export const STATIC_CLASS_NAMES: readonly string[] = Object.freeze(
	TABLES.flatMap((table) => Object.keys(table)),
);

/**
 * The static class `ctx.full` names, if any. A static has no negative — none
 * carries a sign — so the dispatch never hands it a signed class, even under a
 * root whose other values negate: `-zoom-in` and `-translate-none` compile to
 * nothing (`DispatchEntry.signed`, utilities/index.ts).
 */
export function lookupStatic({ full }: UtilityContext): UtilityResult | null {
	return STATICS[full] ?? null;
}
