/**
 * A stylesheet without its Rainbow Index in it: the directives removed, and
 * whether what is left styles anything.
 *
 * Directives are found by the directive parser's own recognizer, so what is
 * stripped here is exactly what `extractDirectives` reads — a directive named
 * inside a comment or a string is neither — and standard `@font-face` rules
 * pass through, being standard at-rules rather than RI directives. Beside the
 * parser rather than under css/ because the question is the directive
 * layer's: which at-rules are directives, which `@import` activates the
 * package, and what `@reference` is.
 */

import { trimCSSWhitespace } from "../chars.js";
import { isCSSAtRuleNamed } from "../css/at-rules.js";
import { readImportTarget } from "../css/imports.js";
import { firstStop, STYLESHEET } from "../css/lexer.js";
import { isRIImportSpecifier } from "./package-imports.js";
import { REFERENCE_DIRECTIVE } from "./names.js";
import { type DirectiveAtRule, directiveAtRules } from "./at-rules.js";
import { DIRECTIVE_TYPES } from "./names.js";

/** The directives {@link stripRIDirectives} strips: every one the parser reads, and `@reference` — a
 *  marker rather than a DirectiveType, which must reach the output no more
 *  than a directive does. Named as written (css/at-rules.ts' policy). */
const STRIPPED_DIRECTIVES: ReadonlySet<string> = new Set([...DIRECTIVE_TYPES, REFERENCE_DIRECTIVE]);

/**
 * Whether an at-rule named `name` is one {@link stripRIDirectives} takes out:
 * a directive ({@link STRIPPED_DIRECTIVES}, as written), or an `@import` in any
 * case, which it strips when it activates the package. The one answer to
 * "which at-rules does stripping look at", which the PostCSS plugin's tree
 * (integrations/postcss/tree.ts) reads too.
 */
export function isStrippedAtRule(name: string): boolean {
	return STRIPPED_DIRECTIVES.has(name) || isCSSAtRuleNamed(name, "import");
}

/** {@link isStrippedAtRule} as the name set the directive walk takes. */
const STRIPPED_AT_RULES = { has: isStrippedAtRule };

/**
 * `css` without its RI directives, its `@reference`, and the `@import` that
 * activates the package — the stylesheet a browser reads.
 *
 * A directive that never ends runs to the end of the text, as CSS recovers from
 * an unterminated at-rule — unless nothing after its name could have ended it,
 * no `;` or `{` anywhere, not even in a string: that is a directive's name in
 * text, the way a sentence names one, and it stays. One an enclosing block
 * closes before it ends stops at that block's `}`, which stays too.
 */
export function stripRIDirectives(css: string): string {
	const parts: string[] = [];
	let cursor = 0;
	for (const rule of directiveAtRules(css, STRIPPED_AT_RULES)) {
		if (!strips(css, rule)) continue;
		parts.push(css.slice(cursor, rule.start));
		cursor = rule.end;
	}
	parts.push(css.slice(cursor));
	return trimCSSWhitespace(parts.join(""));
}

/**
 * Whether {@link stripRIDirectives} takes `rule` out. One that names its target
 * has said what it is however it ends: CSS ends an unterminated at-rule with
 * the text, and activation reads it there.
 *
 * - An `@import` goes when it names the package and ends as a statement: at
 *   its `;`, or at the end of the text.
 * - A `@reference` goes unless it runs to the end of the text naming nothing.
 * - Any other directive goes unless it runs to the end of the text with no `;`
 *   or `{` after its name: that is its name in prose.
 */
function strips(css: string, { name, nameEnd, ending }: DirectiveAtRule): boolean {
	if (isCSSAtRuleNamed(name, "import")) {
		const { target } = readImportTarget(css, nameEnd);
		return (
			target !== null && isRIImportSpecifier(target) && (ending === "statement" || ending === "eof")
		);
	}
	if (name === REFERENCE_DIRECTIVE) {
		return ending !== "eof" || readImportTarget(css, nameEnd).target !== null;
	}
	return ending !== "eof" || /[;{]/.test(css.slice(nameEnd));
}

/**
 * Whether a stylesheet holds CSS of its own, beyond the directives that declare
 * a theme and the `@import`s that assemble one.
 *
 * What is left after {@link stripRIDirectives} is the stylesheet a browser would
 * read, and a `{` in it is a rule — `h1 { font-size: 2rem }`, a `@media`, a
 * `@font-face`, `.card { @apply p-4 }`. A file with none is a partial: it
 * declares part of a theme and styles nothing, which is what a `./tokens.css`
 * is, and what separates it from a stylesheet an app links
 * (project/entry-kind.ts reads it for exactly that).
 *
 * Cheap: a lookup asks it once per candidate, and the answer only ever has to
 * tell a token file from a stylesheet. But read as CSS, by the lexer: the
 * stripped text keeps its comments, and a `{` in one — a usage note in a
 * `tokens.css` that shows `.card { @apply … }` — or in a string is no rule.
 * Looked for in the text, it made a token file count as a stylesheet.
 */
export function hasOwnCSSRules(css: string): boolean {
	return firstStop(stripRIDirectives(css), 0, "{", STYLESHEET) !== -1;
}
