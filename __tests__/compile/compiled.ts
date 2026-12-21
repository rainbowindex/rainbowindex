/**
 * What the compile suites read a whole compile by, beside the kit's readers of
 * compiled CSS (helpers/engine/compiled-css.ts): the token layer an entry's compile
 * writes, found by its section's kind (`Section`, compile/layers.ts), what it
 * writes outside it, and the entry's analysis as a repeat build reads it. The
 * kit's `tokenLayer` is the other kind's: the `:where(:root)` block a
 * referencing stylesheet writes.
 */

import { analyzeEntry, type EntryAnalysis } from "../../src/compile/analyze.js";
import type { Section, SectionKind } from "../../src/compile/layers.js";
import { printDeclaration } from "../../src/css/print.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { readCSS, readRules } from "../helpers/engine/compiled-css.js";

/** What a reader of an entry's compile takes of it: its sections, each with its kind, and its own CSS. */
interface Sections {
	readonly kinded: readonly Section[];
	readonly userCSS: string;
}

/** The text of the section of `kind` an entry's compile wrote, or undefined for none. */
export function sectionOf(
	{ kinded }: Pick<Sections, "kinded">,
	kind: SectionKind,
): string | undefined {
	return kinded.find((section) => section.kind === kind)?.css;
}

/** The token layer an entry's compile wrote, as its section's text, or undefined for none. */
export function tokenSection(compiled: Pick<Sections, "kinded">): string | undefined {
	return sectionOf(compiled, "tokens");
}

/**
 * The declarations of an entry's token layer, in order, each as the printer
 * writes it (`--name: value;`), or none when it wrote no layer.
 */
export function entryTokenLayer(compiled: Pick<Sections, "kinded">): string[] {
	const section = tokenSection(compiled);
	return section === undefined ? [] : [...readRules(section)[0].declarations];
}

/** What the rest of a compile writes besides its token layer. */
export interface OutsideTokenLayer {
	/** The selector of every rule, at any depth, its whitespace collapsed. */
	readonly selectors: readonly string[];
	/** Every declaration, in a rule or an at-rule such as `@property`, as the printer writes it. */
	readonly declarations: readonly string[];
}

/** Every rule and declaration of `compiled` outside its token layer: its other sections, and the project's own CSS. */
export function outsideTokenLayer({ kinded, userCSS }: Sections): OutsideTokenLayer {
	const rest = [...kinded.filter(({ kind }) => kind !== "tokens").map(({ css }) => css), userCSS];
	const declarations: string[] = [];
	for (const css of rest) {
		readCSS(css).walkDecls(({ prop, value, important }) => {
			declarations.push(printDeclaration(prop, value, important));
		});
	}
	return {
		selectors: rest.flatMap((css) => readRules(css).map(({ selector }) => selector)),
		declarations,
	};
}

/**
 * The analysis of the entry `css`, with no `@import` followed, through the
 * entry memo, as an entry's build reads it (`compileEntry`): one text, one
 * theme object, whichever build asked first.
 */
export function keptEntryAnalysis(css: string): EntryAnalysis {
	return analyzeEntry(stylesheetOf(css, undefined, null), { kept: true });
}
