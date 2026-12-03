/**
 * A rule body as written — `color: red; &:hover { color: blue; }` — read into
 * its statements and the blocks nested in it, and a declaration read into its
 * property and value.
 *
 * A custom `@utility`'s body (utilities/custom-index.ts) arrives here with its
 * comments already removed, and the migrator (migrate/theme.ts) reads a
 * declaration through {@link parseDeclaration}. What is read here is CSS alone,
 * walked by css/lexer.ts: a `;`, `{` or `}` inside a string, a parenthesized
 * group or after a backslash is text, so `[data-x="{a;b}"]` and `url(a;b)` end
 * nothing.
 */

import { keyword } from "./keywords.js";
import { VALUE_TEXT, walk } from "./lexer.js";
import {
	CC_BACKSLASH,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_SEMICOLON,
	CSS_WHITESPACE_CLASS,
	collapseCSSWhitespace,
	isCSSWhitespace,
	skipWhile,
	trimCSSWhitespace,
	trimCSSWhitespaceEnd,
} from "../chars.js";

/** One level of a rule body: its statements in source order, and its blocks. */
export interface RuleBodyNode {
	/** The block's prelude — a selector or an at-rule — with authored whitespace
	 *  runs collapsed to one space; "" at the root. */
	readonly prelude: string;
	/** Each statement, trimmed: a declaration, or an at-statement like `@apply p-4`. */
	readonly statements: string[];
	readonly blocks: RuleBodyNode[];
}

/**
 * Read a rule body into its statements and nested blocks, recursively. A block
 * with an empty prelude is malformed; it is read, so its braces balance, and left
 * out.
 */
export function parseRuleBody(body: string): RuleBodyNode {
	const root: RuleBodyNode = { prelude: "", statements: [], blocks: [] };
	const stack: RuleBodyNode[] = [root];
	let start = 0;
	const flush = (end: number): void => {
		const statement = trimCSSWhitespace(body.slice(start, end));
		if (statement) stack[stack.length - 1].statements.push(statement);
	};
	walk(
		body,
		0,
		(code, i, parens) => {
			if (parens > 0) return undefined;
			if (code === CC_SEMICOLON) {
				flush(i);
				start = i + 1;
			} else if (code === CC_BRACE_OPEN) {
				const prelude = collapseCSSWhitespace(trimCSSWhitespace(body.slice(start, i)));
				const node: RuleBodyNode = { prelude, statements: [], blocks: [] };
				if (prelude) stack[stack.length - 1].blocks.push(node);
				stack.push(node);
				start = i + 1;
			} else if (code === CC_BRACE_CLOSE) {
				flush(i);
				if (stack.length > 1) stack.pop();
				start = i + 1;
			}
			return undefined;
		},
		VALUE_TEXT,
	);
	flush(body.length);
	return root;
}

/**
 * Properties whose value carries meaning in its line breaks.
 *
 * `grid-template-areas` draws the grid: each string is a row, and collapsing
 * the newlines between them turns a legible map into one line. `grid-template`
 * and `grid` take the same row strings in their shorthand. Nothing else in CSS
 * uses whitespace outside a string as anything but a separator.
 */
const LAYOUT_SHAPED_PROPERTIES = new Set(["grid-template-areas", "grid-template", "grid"]);

/**
 * A declaration value with authored line breaks collapsed to single spaces, so
 * the emitted stylesheet does not mirror how the source is formatted: running a
 * CSS formatter over a directive file — wrapping one long `box-shadow` — leaves
 * the output's bytes alone.
 *
 * Quoted strings, comments and escapes are copied out untouched. Whitespace
 * inside a string is content — `content: "a  b"` means two spaces — and an
 * escaped one is part of the token it escapes into.
 *
 * Only CSS whitespace collapses, and only CSS whitespace is dropped from the
 * value's ends. A no-break space is not whitespace to CSS, and removing it would
 * change the value rather than its formatting, so it is copied like any other
 * character wherever it stands. That is why the text after the colon comes in
 * as written: a `String#trim` before the call would take an edge one away.
 *
 * There is no fast path for a value that is already collapsed: the walk leaves
 * one unchanged, and a pre-check would have to know every case the walk
 * changes.
 */
function normalizeDeclarationValue(property: string, value: string): string {
	if (LAYOUT_SHAPED_PROPERTIES.has(keyword(property))) return trimCSSWhitespace(value);

	let out = "";
	const copy = (start: number, end: number): void => {
		out += value.slice(start, end);
	};
	walk(
		value,
		0,
		(code, i) => {
			if (code === CC_BACKSLASH) {
				copy(i, i + 2);
				return i + 2;
			}
			if (!isCSSWhitespace(code)) {
				out += value[i];
				return undefined;
			}
			// One space for a run, and none at either end of the value or where the
			// next character makes it noise: before a comma, because a formatter
			// breaks *after* one and the separator would be left floating; and
			// before `)`, where `var(--x, )` and `var(--x,)` are the same empty
			// fallback and the no-space spelling is this project's canonical one —
			// the engine's own chains write it that way, so a value read out of a
			// stylesheet and the identical value the engine composes come out the
			// same.
			//
			// A space *after* a comma is left alone: `0 0 #0000, 0 0 #0000`
			// needs it.
			const end = skipWhile(value, i + 1, isCSSWhitespace);
			const next = value[end];
			if (out !== "" && next !== undefined && next !== "," && next !== ")" && !out.endsWith(" ")) {
				out += " ";
			}
			return end;
		},
		{ ...VALUE_TEXT, string: copy, comment: copy },
	);
	return out;
}

/**
 * A trailing `!important`, from its bang: CSS whitespace may stand between the
 * bang and the word, and after the word.
 */
const IMPORTANT_TAIL_RE = new RegExp(
	`!${CSS_WHITESPACE_CLASS}*important${CSS_WHITESPACE_CLASS}*$`,
	"i",
);

/**
 * A value with the `!important` that closes it taken off: what stands before
 * it, its trailing CSS whitespace trimmed, and the flag as it is written —
 * `! important` and `!IMPORTANT` included — or null when there is none. The
 * one reading of the flag, for a declaration ({@link parseDeclaration}) and
 * for a shadow layer (utilities/effects/shadow-layer.ts), which puts it back as written.
 */
export function splitImportant(value: string): { value: string; important: string | null } {
	// Most values carry no flag, and every declaration of a body is read.
	const bang = value.includes("!") ? IMPORTANT_TAIL_RE.exec(value) : null;
	if (bang === null) return { value, important: null };
	return {
		value: trimCSSWhitespaceEnd(value.slice(0, bang.index)),
		important: trimCSSWhitespaceEnd(bang[0]),
	};
}

/** One declaration, `!important` held as a flag rather than as part of its value. */
export interface Declaration {
	property: string;
	value: string;
	important?: true;
}

/**
 * A declaration statement read into its property and value, the value
 * normalized ({@link normalizeDeclarationValue}), or null when the statement is
 * not one. `!important` is the declaration's, not its value's: held as a flag,
 * it is written once even when a class using the declaration adds its own `!`.
 */
export function parseDeclaration(statement: string): Declaration | null {
	const colon = statement.indexOf(":");
	if (colon === -1) return null;
	const property = trimCSSWhitespace(statement.slice(0, colon));
	const { value, important } = splitImportant(
		normalizeDeclarationValue(property, statement.slice(colon + 1)),
	);
	if (!property || !value) return null;
	return important === null ? { property, value } : { property, value, important: true };
}
