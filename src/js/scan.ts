// ---------------------------------------------------------------------------
// JS scan — the walkers over a JavaScript expression
// ---------------------------------------------------------------------------
// What the readers of JavaScript ask of it, each a small consumer of the one
// lexer (js-cursor.ts's `CodeCursor`): where a bracket or a literal closes,
// where an expression container ends as a file's regions read it, an argument
// list's top-level parts, a walk of the code alone, and whether a word or a
// string is a key. The scanner's collectors read JavaScript through these, and
// the CLI reads the files it edits — an app's entry, its Vite config — with
// them too (cli/vite-config.ts, and imports.ts for cli/source-edit.ts).
//
// A `<` is code to a walker unless its caller hands it a {@link JSXReader}:
// the scanner hands each the one its file's regions recorded the elements by,
// so a walk over a stretch of a file reads an element as the regions did.

import {
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_COLON,
	CC_COMMA,
	CC_DOT,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	CC_QUESTION,
	CC_BACKTICK,
	isUnicodeSpaceCode,
	skipWhile,
	skipWhileBack,
} from "../chars.js";
import { blank } from "../text.js";
import {
	CodeCursor,
	expectsOperand,
	isQuoteCode,
	type JSXReader,
	literalTextEnd,
	skipComment,
} from "./cursor.js";

/**
 * The bracket that closes the one `code` opens — `(`, `[`, `{` — or -1 when
 * `code` opens none. The one bracket model: every reader that steps over a
 * bracketed span closes it with the bracket it opened with.
 */
export function closerOf(code: number): number {
	if (code === CC_PAREN_OPEN) return CC_PAREN_CLOSE;
	if (code === CC_BRACKET_OPEN) return CC_BRACKET_CLOSE;
	if (code === CC_BRACE_OPEN) return CC_BRACE_CLOSE;
	return -1;
}

/**
 * Index of the quote closing the literal that opens at `open`, a `'`, `"` or
 * `` ` ``, or -1 when its line (a `'` or `"` literal) or `to` ends it first. A
 * template's interpolations are read as code, so a backtick inside one closes
 * nothing.
 */
export function closingQuote(
	source: string,
	open: number,
	to = source.length,
	jsx?: JSXReader,
): number {
	const quote = source.charCodeAt(open);
	if (quote === CC_BACKTICK) {
		const cursor = new CodeCursor(source, open, to, { jsx });
		while (cursor.next()) {
			if (cursor.kind === "template-close" && cursor.depth === 0) return cursor.start;
		}
		return -1;
	}
	const end = literalTextEnd(source, open, to);
	return end < to && source.charCodeAt(end) === quote ? end : -1;
}

/**
 * Whether the `[` at `open`, in code, reads a property — `styles["card"]`,
 * `list()[0]`, `"ab"[1]`, `row?.[key]` — rather than opening an array: it
 * follows an operand, a literal's closing quote, or `?.`. What its brackets
 * hold names a property, so a string there is no value of the expression
 * around it. `from` is where the expression starts.
 */
export function opensMemberAccess(source: string, open: number, from = 0): boolean {
	const last = prevCodeIndex(source, open, from);
	if (last < from) return false;
	const code = source.charCodeAt(last);
	// The `[` is code, so a quote before it closed a literal.
	if (isQuoteCode(code)) return true;
	if (code === CC_DOT) return source.charCodeAt(last - 1) === CC_QUESTION;
	return !expectsOperand(source, last);
}

/**
 * Index of the bracket closing the one at `start`, or -1 when nothing does
 * before `to` ({@link CodeCursor}).
 */
export function findMatchingBracket(
	source: string,
	start: number,
	to = source.length,
	jsx?: JSXReader,
): number {
	if (closerOf(source.charCodeAt(start)) === -1) return -1;
	const cursor = new CodeCursor(source, start, to, { jsx });
	while (cursor.next()) {
		if (cursor.kind === "close" && cursor.depth === 0) return cursor.start;
	}
	return -1;
}

/**
 * Index of the `}` closing the expression container whose `{` is at `open` —
 * markup's `{…}` — read as a file's regions read it ("braces-only",
 * {@link CodeCursorOptions.closers}): a `}` closes it past a `(` that never
 * closed. -1 when nothing closes it before `to`.
 */
export function expressionEnd(source: string, open: number, to = source.length): number {
	const cursor = new CodeCursor(source, open + 1, to, { closers: "braces-only", expression: true });
	while (cursor.next()) {
		if (cursor.kind === "interpolation-close" && cursor.depth === 0) return cursor.start;
	}
	return -1;
}

/** What {@link walkCode} reports of a stretch of JavaScript. Each member is optional, and a walk that leaves one out skips that part. */
export interface CodeVisitor {
	/** Each run of code, `[start, end)`, its brackets included. */
	code?(start: number, end: number): void;
	/**
	 * Each quoted string, from its opening quote to its closing one (to its
	 * last character when its line or the input ends first).
	 */
	quoted?(open: number, close: number): void;
	/**
	 * Each run of a template literal's text, `[start, end)`, between its
	 * interpolations — which are code, walked the same way in between, in
	 * source order. `terminated` is false for a tail the input cut off.
	 */
	template?(start: number, end: number, terminated: boolean): void;
}

/**
 * Walk `source[from, to)` as JavaScript, reporting each run of code, each
 * quoted string, and each run of a template literal's text. Comments and
 * regular expression literals are none of them. The text of a literal is a
 * value, a class list most often, and never syntax, and a comment is neither.
 */
export function walkCode(source: string, visitor: CodeVisitor, from = 0, to = source.length): void {
	const cursor = new CodeCursor(source, from, to);
	let codeStart = from;
	while (cursor.next()) {
		const { kind, start, end } = cursor;
		if (kind === "code" || kind === "open" || kind === "close") continue;
		if (start > codeStart) visitor.code?.(codeStart, start);
		if (kind === "quoted") visitor.quoted?.(start, end - 1);
		else if (kind === "template-text") visitor.template?.(start, end, cursor.terminated);
		codeStart = end;
	}
	if (to > codeStart) visitor.code?.(codeStart, to);
}

/**
 * Each run of code at the top level of `source[from, to)` — outside every
 * bracket, literal, comment and template that opens in it — handed to `visit`
 * as `[start, end)`, in order: an object literal's own keys, a function body's
 * own statements. A bracket that never closes takes the rest of the input.
 */
export function walkTopLevel(
	source: string,
	from: number,
	to: number,
	visit: (start: number, end: number) => void,
	jsx?: JSXReader,
): void {
	const cursor = new CodeCursor(source, from, to, { jsx });
	while (cursor.next()) {
		if (cursor.kind === "code" && cursor.depth === 0) visit(cursor.start, cursor.end);
	}
}

/**
 * `source` with only its code left, at the same offsets: a comment, a regular
 * expression, a template's text and what a string holds are spaces, and a
 * string keeps its quotes, so a pattern matched over it matches code alone.
 */
export function codeOnly(source: string): string {
	const parts: string[] = [];
	let copied = 0;
	const keep = (start: number, end: number): void => {
		parts.push(blank(source.slice(copied, start)), source.slice(start, end));
		copied = end;
	};
	walkCode(source, {
		code: keep,
		quoted(open, close) {
			keep(open, open + 1);
			if (close > open) keep(close, close + 1);
		},
	});
	parts.push(blank(source.slice(copied)));
	return parts.join("");
}

/**
 * Index of the first character at or after `start` that is neither JavaScript
 * whitespace nor inside a comment: what separates two tokens of code, a
 * no-break space as much as a space.
 */
export function skipTrivia(source: string, start: number): number {
	let i = skipWhile(source, start, isUnicodeSpaceCode);
	for (;;) {
		const afterComment = skipComment(source, i, source.length);
		if (afterComment === -1) return i;
		i = skipWhile(source, afterComment, isUnicodeSpaceCode);
	}
}

/**
 * Index of the next character of code at or after `at` — {@link skipTrivia}:
 * whitespace and comments passed over — or `to` when none stands before it.
 */
export function nextCodeIndex(source: string, at: number, to = source.length): number {
	return Math.min(skipTrivia(source, at), to);
}

/**
 * Index of the last character before `at`, and not before `floor`, that is no
 * JavaScript whitespace, or `floor - 1` when there is none. A comment is the
 * walk's to know, since no backward step can tell one: a {@link CodeCursor}'s
 * `before` passes over them, and a file's regions put each in its own region.
 */
export function prevCodeIndex(source: string, at: number, floor = 0): number {
	return skipWhileBack(source, at - 1, isUnicodeSpaceCode, floor - 1);
}

/**
 * Whether what follows the character of code at `previous` — or the start of
 * an expression from `from`, when `previous` is before it — opens an object
 * entry: it is the expression's first token, or a `{` or a `,` stands before
 * it. That is what tells a key from the consequent of a ternary, which a `:`
 * follows too.
 */
export function opensEntryAfter(source: string, previous: number, from: number): boolean {
	if (previous < from) return true;
	const code = source.charCodeAt(previous);
	return code === CC_BRACE_OPEN || code === CC_COMMA;
}

/**
 * Whether the key whose text ends at `keyEnd`, with the code at `previous`
 * before it, in an expression `[from, to)`, is an object key: it opens an
 * entry ({@link opensEntryAfter}) and a `:` follows it, comments and
 * whitespace between ({@link nextCodeIndex}). The one answer to "is this word
 * or string a key", for the expression collectors, the whole-file scan's code
 * words and the config reader (object-literal.ts) alike: `{ "p-2" /* c *\/ : on }`
 * is a key to each of them.
 */
export function isObjectKeyAt(
	source: string,
	previous: number,
	keyEnd: number,
	from: number,
	to: number,
): boolean {
	const after = nextCodeIndex(source, keyEnd, to);
	return (
		after < to && source.charCodeAt(after) === CC_COLON && opensEntryAfter(source, previous, from)
	);
}

/** `source[from, to)` with the whitespace at its edges left out, or null when nothing is left. */
export function trimmedRange(
	source: string,
	from: number,
	to: number,
): readonly [start: number, end: number] | null {
	const start = skipWhile(source, from, isUnicodeSpaceCode);
	if (start >= to) return null;
	return [start, skipWhileBack(source, to - 1, isUnicodeSpaceCode, start) + 1];
}

/**
 * `source[from, to)` split at its top-level commas — an argument list's
 * arguments, an object literal's entries, an array's elements — each `[start,
 * end)` trimmed, in the file's offsets. A comma inside a literal, a comment, a
 * regular expression or a bracket splits nothing, and a template literal is one
 * literal, interpolations included: `` `m-1 ${a, b}` `` is one part whatever the
 * comma operator inside it does. A bracket that never closes takes the rest of
 * the input into one part. A part with nothing in it — an array hole, a stray
 * comma — is left out.
 */
export function splitTopLevelArgs(
	source: string,
	from = 0,
	to = source.length,
	jsx?: JSXReader,
): Array<{ start: number; end: number }> {
	const parts: Array<{ start: number; end: number }> = [];
	const pushPart = (partFrom: number, partTo: number): void => {
		const part = trimmedRange(source, partFrom, partTo);
		if (part !== null) parts.push({ start: part[0], end: part[1] });
	};
	let partStart = from;
	walkTopLevel(
		source,
		from,
		to,
		(start, end) => {
			for (let i = start; i < end; i++) {
				if (source.charCodeAt(i) !== CC_COMMA) continue;
				pushPart(partStart, i);
				partStart = i + 1;
			}
		},
		jsx,
	);
	pushPart(partStart, to);
	return parts;
}
