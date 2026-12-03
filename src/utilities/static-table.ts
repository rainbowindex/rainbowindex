/**
 * The static tables: each family's keyword classes, written as families of
 * names rather than one result per class. utilities/statics.ts gathers every
 * family's table into the one static lookup.
 */

import { single, type UtilityResult } from "./result.js";

/**
 * A family of keyword classes: `<root>-<name>` sets `property` to the name's
 * CSS — the name itself for a list, the mapped value for a record. A `""` root
 * makes the name the whole class (`block`, `hidden`), and a `""` name the bare
 * root (`grow`, `clear`).
 *
 * A keyword is a static when it is a whole class with no root (`block`,
 * `flex`), or when it writes something its root's other values do not — another
 * property (`object-cover` beside `object-[…]`), several declarations
 * (`scale-none` beside the scale slots), an irregular result. A keyword that
 * writes its root's own property belongs on the root's ladder
 * (utilities/ladder.ts), where the theme's scale is read before it and the root
 * claims it (merge/prefix-props.generated.ts, `RowValues` in
 * utilities/roots/types.ts); a static has a claim row of its own
 * (merge/static-props.generated.ts).
 *
 * Some families still list same-property keywords here — `cursor-*`,
 * `align-*`, `basis-full`, `flex-none`, `perspective-none`. The enumeration
 * labels each a static (utilities/enumerate.ts), which the editor's completions
 * show, so moving one onto its ladder relabels it there and moves its claim row
 * in the generated tables (`__tests__/generated.test.ts`): a change to make on
 * purpose, never as tidying.
 */
export interface KeywordFamily {
	readonly root: string;
	readonly property: string;
	readonly values: readonly string[] | Readonly<Record<string, string>>;
}

/** A whole class name and the declarations it emits. */
export type StaticTable = Readonly<Record<string, UtilityResult>>;

/**
 * One family module's static classes: its keyword families, then the few whose
 * declarations do not fit one — several properties, or a value that is not the
 * keyword. Frozen, results included: every class that names one shares it.
 */
export function staticTable(
	families: readonly KeywordFamily[],
	irregular: StaticTable = {},
): StaticTable {
	const table: Record<string, UtilityResult> = {};
	for (const { root, property, values } of families) {
		const entries = Array.isArray(values)
			? values.map((value): [string, string] => [value, value])
			: Object.entries(values);
		for (const [name, value] of entries) {
			const cls = root === "" ? name : name === "" ? root : `${root}-${name}`;
			table[cls] = single(property, value);
		}
	}
	Object.assign(table, irregular);
	for (const result of Object.values(table)) {
		Object.freeze(result.declarations);
		Object.freeze(result);
	}
	return Object.freeze(table);
}
