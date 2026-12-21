/**
 * "Every root, with these values": one sweep for the suites that hold a rule
 * over every registered root, instead of a loop per suite.
 *
 * The universe is the dispatch's (`PREFIX_DISPATCH`): the roots a class can be
 * resolved on. The vocabulary's `ROOTS` and the rows' roots are the same list,
 * so a sweep has no root list to choose. A sweep with no root or no value to
 * try throws, the way `rows()` refuses an empty table: a rule held over
 * nothing passes for nothing.
 */

import { joinRoot } from "../../../src/utilities/build.js";
import { PREFIX_DISPATCH } from "../../../src/utilities/index.js";
import type { Ladder } from "../../../src/utilities/ladder.js";
import { ROOT_GROUPS } from "../../../src/utilities/roots/index.js";
import { isLadderReading, type RootGroup } from "../../../src/utilities/roots/types.js";
import { negates } from "../../../src/vocabulary/roots.js";
import { faults } from "../kit/rows.js";

/** How a sweep writes its classes. */
export interface Sweep {
	/**
	 * The `-` spellings too, `-<root>-<value>`: `true` for every root, so a sweep
	 * can hold that a root with no negative refuses one; `"negating"` for the
	 * roots that negate (`negates`, vocabulary/roots.ts) alone.
	 */
	readonly signed?: boolean | "negating";
}

/** One class a sweep writes: the class, the root it is written on, and the value. */
interface Swept {
	readonly cls: string;
	readonly root: string;
	readonly value: string;
}

/** Every registered root with each of `values`, signed as `sweep` says; nothing to sweep throws. */
function* swept(values: readonly string[], { signed = false }: Sweep): Generator<Swept> {
	const roots = [...PREFIX_DISPATCH.keys()];
	if (roots.length === 0 || values.length === 0) {
		throw new Error("a root sweep with nothing to sweep");
	}
	for (const root of roots) {
		const negated = signed === true || (signed === "negating" && negates(root));
		for (const value of values) {
			const cls = joinRoot(root, value);
			yield { cls, root, value };
			if (negated) yield { cls: `-${cls}`, root, value };
		}
	}
}

/**
 * Every registered root written with each of `values` — `""` is the bare root —
 * and, with `signed`, negated: the class universe a sweep reads, in root order.
 */
export function rootClasses(values: readonly string[], sweep: Sweep = {}): string[] {
	return [...swept(values, sweep)].map(({ cls }) => cls);
}

/**
 * {@link rootClasses}, each handed to `check` with the root it was written on
 * and the value: one line per class `check` finds fault with, `"<cls>: <fault>"`
 * ({@link faults}).
 */
export function sweepRoots(
	values: readonly string[],
	check: (cls: string, root: string, value: string) => string | null,
	sweep: Sweep = {},
): string[] {
	return faults(
		swept(values, sweep),
		({ cls, root, value }) => check(cls, root, value),
		({ cls }) => cls,
	);
}

/** The registration row of `root` (utilities/roots/). Throws on a root no row registers. */
export function rowOf(root: string): RootGroup {
	const row = ROOT_GROUPS.find((group) => group.roots.includes(root));
	if (row === undefined) throw new Error(`no row registers "${root}"`);
	return row;
}

/** Every root whose row reads a ladder, and the ladder. */
export function everyLadder(): [root: string, ladder: Ladder][] {
	return ROOT_GROUPS.flatMap(({ roots, resolvers }) =>
		resolvers.flatMap((reading) =>
			isLadderReading(reading) ? roots.map((root): [string, Ladder] => [root, reading.ladder]) : [],
		),
	);
}

/** The ladder `root`'s row reads. Throws on a row that reads none. */
export function ladderOf(root: string): Ladder {
	const found = everyLadder().find(([at]) => at === root);
	if (found === undefined) throw new Error(`"${root}" reads no ladder`);
	return found[1];
}
