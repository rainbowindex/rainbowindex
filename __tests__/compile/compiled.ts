/**
 * What the compile suites read a whole compile by, beside the kit's readers of
 * compiled CSS (helpers/compiled-css.ts), and parsed as those are: the
 * sections an entry's compile writes, the token layer among them, and the
 * entry's analysis as a repeat build reads it.
 *
 * An entry's token layer is the bare `:root` section ahead of the rules, which
 * declares custom properties alone. The corner-shape section opens with a
 * `:root` of its own that sets `corner-shape`, and preflight's `:root` sits
 * inside its own section; neither is the token layer. The kit's `tokenLayer`
 * is the other kind's: the `:where(:root)` block a referencing stylesheet
 * writes.
 */

import { analyzeEntry, type EntryAnalysis } from "../../src/compile/analyze.js";
import type { CompileProjectResult } from "../../src/compile/pipeline.js";
import { printDeclaration } from "../../src/css/print.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { normal, readCSS, readRules } from "../helpers/compiled-css.js";

/** What a reader of an entry's compile takes of it. */
type Sections = Pick<CompileProjectResult, "sections" | "userCSS">;

/** Whether `section` is a token layer: it opens with a bare `:root` that declares custom properties alone. */
function isTokenSection(section: string): boolean {
	const first = readCSS(section).first;
	return (
		first?.type === "rule" &&
		normal(first.selector) === ":root" &&
		first.nodes.every((node) => node.type !== "decl" || node.prop.startsWith("--"))
	);
}

/** The token layer an entry's compile wrote, as its section's text, or undefined for none. */
export function tokenSection({ sections }: Pick<Sections, "sections">): string | undefined {
	return sections.find(isTokenSection);
}

/**
 * The declarations of an entry's token layer, in order, each as the printer
 * writes it (`--name: value;`), or none when it wrote no layer.
 */
export function entryTokenLayer(compiled: Pick<Sections, "sections">): string[] {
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
export function outsideTokenLayer(compiled: Sections): OutsideTokenLayer {
	const layer = tokenSection(compiled);
	const rest = [...compiled.sections.filter((section) => section !== layer), compiled.userCSS];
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
