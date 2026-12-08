/**
 * A table test, written once.
 *
 * Most suites hold a rule over a table: every class a family lists, every
 * scale a theme has, every row a registry keeps. A suite that writes its own
 * `test.each` around the table decides again, each time, how a row is named,
 * whether a row may appear twice, and what happens to the rows it leaves out —
 * and a row left out without a word is a row nobody tests. {@link rows} answers
 * all three once: one test per row, named for it; a name written twice fails;
 * and a row left out is listed with the reason it has no test here, so the
 * exceptions cannot outlive the table they name.
 *
 * What a class emits is compared in the order it emits it ({@link emits}).
 * `toEqual` on a record ignores key order, and order is part of what a family
 * writes — a slot before the chain that reads it, the prefixed spelling before
 * the standard one, the width before the height — so the kit compares the
 * declarations as entries, and a row written out of order fails.
 *
 * A rule held over a list rather than a table — every class a sweep writes —
 * is one list of what broke it ({@link faults}), asserted empty: the failure
 * names every offender, not the first.
 */

import { expect, test } from "vitest";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import type { StaticTable } from "../../src/utilities/static-table.js";
import { quiet } from "./diagnostics.js";
import { asEmitted, type Emitted, resolveClass } from "./resolve.js";
import { shippedDefaults } from "./theme.js";

/** A table keyed by name: a record, a map, or a list of `[name, value]` entries. */
export type Table<V> =
	| Readonly<Record<string, V>>
	| ReadonlyMap<string, V>
	| readonly (readonly [name: string, value: V])[];

/** The rows of a table a test leaves out: each name, with why it has no test here. */
export type Reasons = Readonly<Record<string, string>>;

function entriesOf<V>(table: Table<V>): (readonly [string, V])[] {
	if (Array.isArray(table)) return [...(table as readonly (readonly [string, V])[])];
	if (table instanceof Map) return [...(table as ReadonlyMap<string, V>).entries()];
	return Object.entries(table as Readonly<Record<string, V>>);
}

/**
 * One test per row of `table`, named for the row, running `run(name, value)`.
 * The rows `except` names are left out, each with its reason.
 *
 * A table the test cannot stand on throws while the suite is collected, so the
 * suite fails before any row runs: a name listed twice (two rows under one
 * name are one row, and the second hides the first), a reason that names no
 * row (the exception has outlived its row: drop it), and a table with no row
 * left to test.
 *
 *     rows(Object.entries(shippedDefaults()), (field, value) => …, {
 *     	spacing: "the spacing base ships",
 *     });
 */
export function rows<V>(
	table: Table<V>,
	run: (name: string, value: V) => void,
	except: Reasons = {},
): void {
	const entries = entriesOf(table);
	const listed = new Set<string>();
	const twice = new Set<string>();
	for (const [name] of entries) (listed.has(name) ? twice : listed).add(name);
	if (twice.size > 0) {
		throw new Error(`a table lists ${[...twice].join(", ")} twice: one row per name`);
	}
	const stale = Object.keys(except).filter((name) => !listed.has(name));
	if (stale.length > 0) {
		throw new Error(`left out, but the table has no row ${stale.join(", ")}: drop the entry`);
	}
	const kept = entries.filter(([name]) => !Object.hasOwn(except, name));
	if (kept.length === 0) throw new Error("a table test with no row left to test");
	test.each(kept)("%s", (name, value) => run(name, value));
}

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

/**
 * One line per item of `items` that `check` finds fault with, `"<item>: <fault>"`,
 * in order — `check` answers the fault, or null for none. `name` writes the
 * item in the line. A list with no item throws, as {@link rows} refuses an
 * empty table: a rule held over nothing passes for nothing.
 *
 *     expect(faults(ROOTS, (root) => (rowOf(root) ? null : "no row"))).toEqual([]);
 */
export function faults<T>(
	items: Iterable<T>,
	check: (item: T) => string | null,
	name: (item: T) => string = String,
): string[] {
	const found: string[] = [];
	let checked = 0;
	for (const item of items) {
		checked++;
		const fault = check(item);
		if (fault !== null) found.push(`${name(item)}: ${fault}`);
	}
	if (checked === 0) throw new Error("a fault list over nothing");
	return found;
}
