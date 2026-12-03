/**
 * The entry model's two questions, asked the way the surfaces ask them: what a
 * stylesheet is (`isEntry` over `stylesheetOf`, as a host asks of an open
 * document), and which entry the lint rules' kept project rests on.
 */

import { isEntry, type ProjectEntryScope } from "../../src/project/entry-kind.js";
import { KEPT_FOR_LINTING, nodeReading } from "../../src/project/project.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { type EntryRelation, stylesheetOf } from "../../src/project/stylesheet.js";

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

/** The entry the lint rules' kept project rests on, or null: none, or a lookup that stopped. */
export function findCSSEntry(cwd: string): string | null {
	const { lookup } = nodeReading(cwd, KEPT_FOR_LINTING).project();
	return lookup.kind === "answered" ? (lookup.entry?.path ?? null) : null;
}
