/**
 * The rule printer — the engine's printer of the tree a class is placed into
 * (`placeUnderBranch`, cascade/wrappers.ts), and, collected while it prints,
 * the part of that text that can read a token.
 *
 * The layout is the placement's, and the printer's (css/print.ts): a class's
 * rule is a block on its selector, the at-rules a variant wraps around it are
 * written flush around it, and the rules of a class's branches are separated
 * by a blank line.
 */

import { CC_AT } from "../chars.js";
import { declarationText, printBlock, wrapBlock } from "../css/print.js";
import { compileCSSFunctions, hasCSSFunctions } from "../theme/tokens/functions.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { CSSDeclaration, DeclarationTree, UtilityNestedBlock } from "../utilities/result.js";
import type { Report } from "../report.js";

/** One class's rule as text, and what in it can read a token. */
export interface RuleText {
	/** The rule, one block per branch of the class's variants. */
	readonly css: string;
	/**
	 * Its declarations and at-rule preludes, one a line, each ended by a `;` as
	 * in the rule — what can read a token. The `;` is what ends a declaration
	 * for the readers of it: the RI-1106 check takes a `color:` up to the next
	 * one (theme/tokens/token-refs.ts), and without it read every declaration after.
	 *
	 * Selectors are left out: a `var()` in a selector never reads a custom
	 * property — `[&[data-t='var(--color-brand-500)']]:flex` matches an
	 * attribute whose value is that literal text — so counting one as demand
	 * would write a variable to `:root` that nothing references. An at-rule
	 * prelude does read one (`@container style(--flip: 1)`), so it stays.
	 */
	readonly tokenReading: string;
}

/** Whether a block's prelude is an at-rule rather than a selector. */
function isAtRule(block: UtilityNestedBlock): boolean {
	return block.selector.charCodeAt(0) === CC_AT;
}

/**
 * Print a class's rule from its placement under each branch of its variants.
 *
 * CSS functions are compiled here, in each piece of text as it is written: a
 * custom utility's body, an arbitrary value and a custom variant's at-rule can
 * each carry one. The token-reading text is gathered from the compiled pieces, so
 * it is the text the rule holds.
 */
export function printRule(
	branches: readonly DeclarationTree[],
	theme: ResolvedTheme,
	report: Report,
): RuleText {
	const reads: string[] = [];
	const compiled = (text: string): string =>
		hasCSSFunctions(text) ? compileCSSFunctions(text, theme, report) : text;
	const prelude = (block: UtilityNestedBlock): string => {
		const text = compiled(block.selector);
		if (isAtRule(block)) reads.push(text);
		return text;
	};
	const declaration = (d: CSSDeclaration): string => {
		const text = compiled(declarationText(d.property, d.value, d.important));
		reads.push(text);
		return `${text};`;
	};
	/** A block's statements: its declarations, then its nested blocks. */
	const body = (content: DeclarationTree): string[] => [
		...content.declarations.map(declaration),
		...content.nested.map((block) => printBlock(prelude(block), body(block))),
	];
	/** A branch's one block: the class's rule, inside the at-rules the branch wraps around it. */
	const branch = (content: DeclarationTree): string => {
		const wrappers: string[] = [];
		let [block] = content.nested;
		while (isAtRule(block) && block.declarations.length === 0 && block.nested.length === 1) {
			wrappers.push(prelude(block));
			[block] = block.nested;
		}
		const rule = printBlock(prelude(block), body(block));
		return wrappers.reduceRight((inner, wrapper) => wrapBlock(wrapper, inner), rule);
	};
	const css = branches.map(branch).join("\n\n");
	return { css, tokenReading: reads.join(";\n") };
}
