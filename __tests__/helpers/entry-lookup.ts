/**
 * The entry lookup's answer, read as the suites assert it: the entry's path,
 * and the lookup on disk run whole, as a command that asks once would run it.
 */

import { resolve } from "node:path";
import type { Report } from "../../src/report.js";
import { entryFilesOnDisk } from "../../src/project/css-files.js";
import { findingsAbout } from "../../src/project/entry-findings.js";
import { answered, type EntryLookup, lookUpEntry } from "../../src/project/entry-lookup.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";

/** The path of the entry `lookup` answered, or `null` with none; a lookup that stopped throws its stop. */
export function entryPathOf(lookup: EntryLookup): string | null {
	return answered(lookup).entry?.path ?? null;
}

/**
 * The entry lookup on disk at `cwd`, through the Node resolver, run whole and
 * kept nowhere: the entry's path, else `null`, with RI-1613 or RI-1605 thrown
 * and what else the lookup found reported to `report`.
 */
export function entryOnDisk(
	cwd: string,
	report: Report,
	{ named }: { readonly named?: string } = {},
): string | null {
	const lookup = answered(
		lookUpEntry({
			root: resolve(cwd),
			resolve: createNodeImportResolver({ cwd }),
			files: entryFilesOnDisk(),
			named,
		}),
	);
	for (const found of findingsAbout(lookup)) report.report(found);
	return lookup.entry?.path ?? null;
}
