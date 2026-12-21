/**
 * What a class emits, asserted over a table of classes ({@link rows}).
 *
 * What a class emits is compared in the order it emits it ({@link emits}).
 * `toEqual` on a record ignores key order, and order is part of what a family
 * writes — a slot before the chain that reads it, the prefixed spelling before
 * the standard one, the width before the height — so the kit compares the
 * declarations as entries, and a row written out of order fails.
 */

import { expect } from "vitest";
import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import type { StaticTable } from "../../../src/utilities/static-table.js";
import { quiet } from "../kit/diagnostics.js";
import { asEmitted, type Emitted, resolveClass } from "./resolve.js";
import { rows, type Table } from "../kit/rows.js";
import { shippedDefaults } from "./theme.js";

export type { Emitted } from "./resolve.js";

/**
 * What `cls` emits under `theme`, in the order it emits it, a property set
 * twice listed twice, or null when nothing answers the class
 * (`ResolvedUtility.emitted`). A class that warns throws: assert on the
 * warning through `resolveClass`, which returns it.
 */
export function emitted(
	cls: string,
	theme: ResolvedTheme = shippedDefaults(),
): readonly Emitted[] | null {
	const resolved = resolveClass(cls, theme);
	return quiet(`emitted("${cls}")`, "resolveClass()", resolved, resolved.emitted);
}

/**
 * What one row of an {@link emits} table says a class sets, in the order it
 * sets it: a record, or `[property, value]` entries where a property is set
 * twice. Null for a class nothing answers.
 */
export type Declarations = Readonly<Record<string, string>> | readonly Emitted[] | null;

/** A row's declarations as entries. */
const rowEntries = (decls: Exclude<Declarations, null>): readonly Emitted[] =>
	Array.isArray(decls) ? decls : Object.entries(decls);

/** What every row of an {@link emits} table shares besides its declarations. */
export interface Emission {
	/**
	 * The selector each class's rule nests its declarations under — a
	 * `:where(& > :not(:last-child))`, a `&::placeholder` — checked as
	 * {@link everyStatic} checks a static's. Unstated, it is not checked.
	 */
	readonly nestedSelector?: string;
	/** The codes each class reports, in order; none when unstated, so a row that warns fails. */
	readonly codes?: readonly string[];
}

/**
 * One test per row: the class resolves under `theme` to exactly the row's
 * declarations, in the order the row writes them — a property it sets twice
 * included, so a row that sets one twice is written as entries — reporting
 * exactly `expected.codes` (nothing, unless stated) and, when stated, nesting
 * under `expected.nestedSelector`.
 *
 *     emits([
 *     	["size-4", { width: "calc(4 * var(--spacing))", height: "calc(4 * var(--spacing))" }],
 *     	["object-left-top", null],
 *     ]);
 *     emits(dividers, shippedDefaults(), { nestedSelector: BETWEEN_CHILDREN });
 *     emits(fullSpaces, shippedDefaults(), { codes: ["RI-1018"] });
 */
export function emits(
	table: Table<Declarations>,
	theme: ResolvedTheme = shippedDefaults(),
	expected: Emission = {},
): void {
	rows(table, (cls, decls) => {
		const resolved = resolveClass(cls, theme);
		expect(resolved.codes, "what it reported").toEqual(expected.codes ?? []);
		expect(resolved.emitted).toEqual(decls === null ? null : rowEntries(decls));
		if (expected.nestedSelector !== undefined) {
			expect(resolved.result?.nestedSelector).toBe(expected.nestedSelector);
		}
	});
}

/**
 * One test per class a family's static table lists: read through the parser
 * and the dispatch as markup is, the class emits exactly what its row of the
 * table declares, in the row's order, and quietly under `theme` — so no other
 * reading answers the name first (a colour-first root's theme colour, a
 * ladder), and none of the family's statics is a name only the table knows.
 */
export function everyStatic(table: StaticTable, theme: ResolvedTheme = shippedDefaults()): void {
	rows(table, (cls, result) => {
		const resolved = resolveClass(cls, theme);
		expect(resolved.warnings).toEqual([]);
		expect(resolved.emitted).toEqual(result.declarations.map(asEmitted));
		expect(resolved.result?.nestedSelector).toBe(result.nestedSelector);
	});
}
