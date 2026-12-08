/**
 * The static tables: each family's keyword classes, written as families of
 * names rather than one result per class, and the classes whose declarations
 * fit no family. A name is in one table once.
 */

import { joinRoot } from "./build.js";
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
 * writes its root's own property belongs on the root's ladder, where the
 * theme's scale is read before it and the root claims it; a static has a claim
 * row of its own.
 *
 * Some families still list same-property keywords here — `cursor-*`,
 * `align-*`, `basis-full`, `flex-none`, `perspective-none`. The enumeration
 * labels each a static, which the editor's completions show, so moving one onto
 * its ladder relabels it there and moves its claim row in the generated
 * tables: a change to make on purpose, never as tidying.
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
 * Throws on a name written twice, which one of the two would silently replace.
 */
export function staticTable(
	families: readonly KeywordFamily[],
	irregular: StaticTable = {},
): StaticTable {
	const entries: [string, UtilityResult][] = [];
	for (const { root, property, values } of families) {
		const named = Array.isArray(values)
			? values.map((value): [string, string] => [value, value])
			: Object.entries(values);
		for (const [name, value] of named)
			entries.push([joinRoot(root, name), single(property, value)]);
	}
	entries.push(...Object.entries(irregular));
	const table = onceEach(entries);
	for (const result of Object.values(table)) {
		Object.freeze(result.declarations);
		Object.freeze(result);
	}
	return Object.freeze(table);
}

/**
 * `entries` as one table with a null prototype — the lookup runs on names from
 * markup, and `constructor` is not a class. Throws on a name given twice.
 */
export function onceEach(
	entries: Iterable<readonly [string, UtilityResult]>,
): Record<string, UtilityResult> {
	const table: Record<string, UtilityResult> = Object.create(null);
	for (const [name, result] of entries) {
		if (Object.hasOwn(table, name)) throw new Error(`The static "${name}" is written twice.`);
		table[name] = result;
	}
	return table;
}
