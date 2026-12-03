/**
 * "Every root, with these values": one sweep for the suites that hold a rule
 * over every registered root, instead of a loop per suite.
 *
 * The universe is the dispatch's (src/utilities/index.ts, `PREFIX_DISPATCH`): the
 * roots a class can be resolved on. The vocabulary's `ROOTS` and the rows'
 * roots are the same list (utilities/roots.test.ts holds the three equal), so a sweep has
 * no root list to choose. A sweep with no root or no value to try throws, the
 * way `rows()` refuses an empty table: a rule held over nothing passes for
 * nothing.
 */

import { PREFIX_DISPATCH } from "../../src/utilities/index.js";
import type { Ladder } from "../../src/utilities/ladder.js";
import { ROOT_GROUPS } from "../../src/utilities/roots/index.js";
import type { RootGroup } from "../../src/utilities/roots/types.js";

/** How a sweep writes its classes. */
export interface Sweep {
	/** Each class negated too: `<root>-<value>` and `-<root>-<value>`. */
	readonly signed?: boolean;
}

/**
 * Every registered root written with each of `values` — `""` is the bare root —
 * and, with `signed`, negated: one line per class `check` finds fault with,
 * `"<cls>: <fault>"`. `check` is handed the class, the root it was written on,
 * and the value.
 */
export function sweepRoots(
	values: readonly string[],
	check: (cls: string, root: string, value: string) => string | null,
	{ signed = false }: Sweep = {},
): string[] {
	const roots = [...PREFIX_DISPATCH.keys()];
	if (roots.length === 0 || values.length === 0) {
		throw new Error("a root sweep with nothing to sweep");
	}
	const faults: string[] = [];
	for (const root of roots) {
		for (const value of values) {
			const cls = value === "" ? root : `${root}-${value}`;
			for (const spelled of signed ? [cls, `-${cls}`] : [cls]) {
				const fault = check(spelled, root, value);
				if (fault !== null) faults.push(`${spelled}: ${fault}`);
			}
		}
	}
	return faults;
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
			typeof reading === "object" && "ladder" in reading
				? roots.map((root): [string, Ladder] => [root, reading.ladder])
				: [],
		),
	);
}

/** The ladder `root`'s row reads. Throws on a row that reads none. */
export function ladderOf(root: string): Ladder {
	const found = everyLadder().find(([at]) => at === root);
	if (found === undefined) throw new Error(`"${root}" reads no ladder`);
	return found[1];
}
