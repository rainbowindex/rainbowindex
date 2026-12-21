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
 * A rule held over a list rather than a table — every class a sweep writes —
 * is one list of what broke it ({@link faults}), asserted empty: the failure
 * names every offender, not the first.
 */

import { test } from "vitest";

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
