/**
 * Every built-in static class — a whole name with fixed declarations — in one
 * table, and the one resolver that reads it.
 *
 * Each family keeps its statics beside its resolvers ({@link StaticTable}) and
 * states them on its registration (`Family.statics`); this is where they meet,
 * and a name is in one family's table only.
 *
 * Where a static is looked up is part of its meaning, because a family's
 * functional reading can answer the same name: `bg-fixed` is a theme colour
 * called `fixed` before it is `background-attachment`, while `text-center` is
 * the alignment before it is a theme size called `center`. The dispatch asks
 * {@link lookupStatic} first on every root that does not say otherwise, and the
 * rows that say otherwise are the colour-first roots.
 */

import type { UtilityContext } from "./context.js";
import type { UtilityResult } from "./result.js";
import { FAMILIES } from "./roots/index.js";
import { onceEach, type StaticTable } from "./static-table.js";

/** Every family's table. A name in two throws, so their order decides nothing. */
const TABLES: readonly StaticTable[] = FAMILIES.flatMap(({ statics }) =>
	statics === undefined ? [] : [statics],
);

const STATICS: Readonly<Record<string, UtilityResult>> = Object.freeze(
	onceEach(TABLES.flatMap((table) => Object.entries(table))),
);

/** Every static class name, in table order. */
export const STATIC_CLASS_NAMES: readonly string[] = Object.freeze(
	TABLES.flatMap((table) => Object.keys(table)),
);

/**
 * The static class `ctx.name` names, if any. A static has no negative — none
 * carries a sign — so the dispatch never hands it a signed class, even under a
 * root whose other values negate: `-zoom-in` and `-translate-none` compile to
 * nothing.
 */
export function lookupStatic({ name }: UtilityContext): UtilityResult | null {
	return STATICS[name] ?? null;
}
