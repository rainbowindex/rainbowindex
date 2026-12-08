/**
 * Where a directive at-rule stands in a stylesheet, and where it ends: the
 * recognizer the parser (extract.ts), the comment reader (suppress.ts), the
 * stylesheet stripper (strip.ts), activation (activation.ts) and the `@apply`
 * grammar (apply-statement.ts) share, so none of them can find a directive or
 * a statement another misses — or read one inside a comment.
 *
 * A leaf over the lexer and the directive names, so the stripper and the
 * browser-safe `@apply` grammar read it without loading a parser.
 */

import { atRules } from "../css/at-rules.js";
import {
	closingBrace,
	DIRECTIVE_TEXT,
	type LexOptions,
	preludeEnd,
	STYLESHEET,
} from "../css/lexer.js";
import { DIRECTIVE_TYPES } from "./names.js";

/**
 * How a directive at-rule ended, as CSS reads it: at its `;` (`statement`); at
 * the `}` that closes its block (`block`); with the rest of the text, when its
 * block never closes (`unclosed`); at the `}` of an enclosing block that
 * closes before it does (`cut`); or with the text, when no `;` or `{` comes
 * before the text ends (`eof`).
 */
type AtRuleEnding = "statement" | "block" | "unclosed" | "cut" | "eof";

/** A directive at-rule: its name, where it stands, its prelude, and how and where it ends. */
export interface DirectiveAtRule {
	readonly name: string;
	readonly start: number;
	readonly nameEnd: number;
	/**
	 * The text between the name and what ends the prelude — a `{`, `;` or `}`,
	 * or the end of the text — as written, comments and all.
	 */
	readonly prelude: string;
	readonly ending: AtRuleEnding;
	/** The block's braces, `close` the end of the text when it never closes; null for an at-rule with no block. */
	readonly block: { readonly open: number; readonly close: number } | null;
	/**
	 * Where the at-rule ends: past its `;` or its block's `}`, at the `}` of an
	 * enclosing block that closes before it does, and at the end of the text
	 * when it never ends there or its block never closes.
	 */
	readonly end: number;
}

/** The at-rule whose name runs from `start` to `nameEnd`, measured as directive text. */
function readAtRule(css: string, name: string, start: number, nameEnd: number): DirectiveAtRule {
	const stop = preludeEnd(css, nameEnd, DIRECTIVE_TEXT);
	const at = { name, start, nameEnd, prelude: css.slice(nameEnd, stop === -1 ? css.length : stop) };
	if (stop === -1) return { ...at, ending: "eof", block: null, end: css.length };
	if (css[stop] === ";") return { ...at, ending: "statement", block: null, end: stop + 1 };
	if (css[stop] === "}") return { ...at, ending: "cut", block: null, end: stop };
	const close = closingBrace(css, stop, DIRECTIVE_TEXT);
	return close === -1
		? { ...at, ending: "unclosed", block: { open: stop, close: css.length }, end: css.length }
		: { ...at, ending: "block", block: { open: stop, close }, end: close + 1 };
}

/**
 * The at-rule names a walk looks for: a set of names as written, or any
 * `has` — the stripper's also takes an `@import` in any case
 * (directives/strip.ts' `isStrippedAtRule`).
 */
export type AtRuleNames = Pick<ReadonlySet<string>, "has">;

/** What {@link walkDirectives} hands each thing it meets. */
export interface DirectiveWalk {
	/** Each at-rule `names` holds, in order. */
	readonly directive: (rule: DirectiveAtRule) => void;
	/** Each other at-rule. Its body is walked after it, so a directive nested in `@media` is found. */
	readonly other?: (name: string, start: number, nameEnd: number) => void;
	/** Each comment outside a directive, as the stylesheet walk reads it. */
	readonly comment?: (start: number, end: number) => void;
}

/**
 * Walk `css` for the at-rules whose name `names` holds: found by the
 * stylesheet walk, outside comments and strings, and measured as directive
 * text. A found at-rule's body is not searched for further at-rules — the walk
 * resumes at its `end`, so one that never ends ends the walk — and any other
 * at-rule's is.
 */
export function walkDirectives(css: string, names: AtRuleNames, visit: DirectiveWalk): void {
	atRules(
		css,
		(name, start, nameEnd) => {
			if (!names.has(name)) {
				visit.other?.(name, start, nameEnd);
				return undefined;
			}
			const rule = readAtRule(css, name, start, nameEnd);
			visit.directive(rule);
			return rule.end;
		},
		STYLESHEET,
		0,
		{ comment: visit.comment },
	);
}

/** Every at-rule in `css` whose name `names` holds, in order, as {@link walkDirectives} finds them. */
export function directiveAtRules(css: string, names: AtRuleNames): DirectiveAtRule[] {
	const found: DirectiveAtRule[] = [];
	walkDirectives(css, names, { directive: (rule) => found.push(rule) });
	return found;
}

/**
 * What {@link walkStylesheet} hands each at-rule: its name, where its `@` is,
 * where its name ends, and how the text around it is read — the stylesheet's
 * rules, or a directive's own (`//` a comment anywhere) inside a directive's
 * body. It returns a number to resume past what it read, or nothing to go on.
 */
export type StylesheetAtRule = (
	name: string,
	start: number,
	nameEnd: number,
	lex: LexOptions,
) => number | undefined;

/**
 * Every at-rule in a stylesheet, as the compiler reads one: the stylesheet
 * walk outside comments and strings, and each directive's body read as
 * directive text, the way its parser reads it. So an `@apply` in a `// note`
 * inside `@color { … }` is no statement here either, while one in a
 * `@utility`'s body is. A visit that reads nothing goes on into the at-rule's
 * body, as a directive nested in `@media` wants.
 */
export function walkStylesheet(css: string, visit: StylesheetAtRule): void {
	const walkFrom = (text: string, from: number, lex: LexOptions): void => {
		atRules(
			text,
			(name, start, nameEnd) => {
				const resumed = visit(name, start, nameEnd, lex);
				if (resumed !== undefined || !DIRECTIVE_TYPES.has(name)) return resumed;
				const rule = readAtRule(css, name, start, nameEnd);
				// The body alone, so the walk inside it stops at its `}`.
				if (rule.block !== null) {
					walkFrom(css.slice(0, rule.block.close), rule.block.open + 1, DIRECTIVE_TEXT);
				}
				return rule.end;
			},
			lex,
			from,
		);
	};
	walkFrom(css, 0, STYLESHEET);
}
