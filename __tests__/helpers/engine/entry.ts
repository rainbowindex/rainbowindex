/**
 * The entry, asked the way the surfaces ask for it: the path a lookup
 * answered, the lookup on disk run whole as a command that asks once runs it,
 * the entry the lint rules' kept project rests on, and what a stylesheet is
 * (`isEntry` over `stylesheetOf`, as a host asks of an open document).
 *
 * A lookup that stopped — RI-1613, RI-1605 — throws its stop unless the
 * caller says it reads a stop as no entry (`stopped: "null"`), as the lint
 * rules do.
 */

import { resolve } from "node:path";
import { entryFilesOnDisk } from "../../../src/project/node/css-files.js";
import { findingsAbout } from "../../../src/project/entry-findings.js";
import { isEntry, type ProjectEntryScope } from "../../../src/project/entry-kind.js";
import { lookUpEntryOn } from "../../../src/project/compiler-entry.js";
import { answered, type EntryLookup } from "../../../src/project/entry-lookup.js";
import {
	KEPT_FOR_LINTING,
	nodeReading,
	type ProjectShelf,
} from "../../../src/project/node/project.js";
import { createNodeImportResolver } from "../../../src/project/node/resolve-import.js";
import type { ImportResolver } from "../../../src/project/resolver.js";
import { type EntryRelation, stylesheetOf } from "../../../src/project/stylesheet.js";
import { type Hearing, hearing } from "../kit/diagnostics.js";

/** What a lookup that stopped answers: its stop, thrown, or no entry. */
export interface StopPolicy {
	readonly stopped: "throw" | "null";
}

/**
 * The path of the entry `lookup` answered, or `null` with none. A lookup that
 * stopped throws its stop, or with `stopped: "null"` answers `null` too.
 */
export function entryPathOf(
	lookup: EntryLookup,
	{ stopped }: StopPolicy = { stopped: "throw" },
): string | null {
	if (lookup.kind === "stopped" && stopped === "null") return null;
	return answered(lookup).entry?.path ?? null;
}

/**
 * The entry lookup on disk at `cwd`, through the Node resolver, run whole and
 * kept nowhere: the entry's path, else `null`, with what else the lookup found
 * heard beside it. A lookup that stopped throws its stop, RI-1613 or RI-1605.
 */
export function entryOnDisk(
	cwd: string,
	{ named }: { readonly named?: string } = {},
): Hearing<string | null> {
	return hearing((report) => {
		const lookup = answered(
			lookUpEntryOn({
				root: resolve(cwd),
				resolve: createNodeImportResolver({ cwd }),
				files: entryFilesOnDisk(),
				named,
			}),
		);
		for (const found of findingsAbout(lookup)) report.report(found);
		return lookup.entry?.path ?? null;
	});
}

/**
 * The entry the lint rules' kept project at `cwd` rests on, or null: none, or a
 * lookup that stopped. Kept on the process's shelf, or on `shelf` — a fresh one
 * (`createProjectShelf`) is what a new process would read.
 */
export function findCSSEntry(cwd: string, shelf?: ProjectShelf): string | null {
	return entryPathOf(nodeReading(cwd, KEPT_FOR_LINTING, shelf).project().lookup, {
		stopped: "null",
	});
}

/** A stylesheet, under the names PostCSS and `inlineDirectiveImports` take. */
export interface StylesheetKindOptions {
	/** The stylesheet's text, as it will be compiled. */
	readonly css: string;
	/** How its `@import` at-rules resolve. */
	readonly resolve: ImportResolver;
	/** Its path, which those imports resolve against. */
	readonly from?: string;
	/** The project's entry, when known; without it the answer is a guess from one file. */
	readonly project?: ProjectEntryScope | null;
}

/** What a stylesheet reached, and whether the compiler builds a stylesheet *for* it. */
export function stylesheetKind({
	css,
	resolve,
	from,
	project,
}: StylesheetKindOptions): EntryRelation & { readonly entry: boolean } {
	const sheet = stylesheetOf(css, from, resolve);
	return { ...sheet.relation, entry: isEntry(sheet, project ?? null) };
}
