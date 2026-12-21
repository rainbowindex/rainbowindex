// ---------------------------------------------------------------------------
// JS scan — the walkers over a JavaScript expression
// ---------------------------------------------------------------------------
// What a reader of JavaScript asks of a stretch of it, each a small walk on the
// lexer (cursor.ts' `CodeCursor`): where a bracket or a literal closes, an
// argument list's top-level parts, a walk of the code alone, where the next
// code character stands, and whether a word or a string is a key.
//
// A `<` is code to a walker unless its caller hands it a {@link JSXReader}:
// the scanner hands each the one its file's regions recorded the elements by,
// so a walk over a stretch of a file reads an element as the regions did.

import {
	CC_BACKTICK,
	CC_BRACE_OPEN,
	CC_COLON,
	CC_COMMA,
	isUnicodeSpaceCode,
	skipWhile,
	skipWhileBack,
} from "../chars.js";
import { blank } from "../text.js";
import { closerOf } from "./chars.js";
import { CodeCursor, type JSXReader, literalTextEnd, skipComment } from "./cursor.js";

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
		if (kind === "word" || kind === "code" || kind === "open" || kind === "close") continue;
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
	// The run the walk is in: words and punctuation, from where it started.
	let run = -1;
	let runEnd = -1;
	while (cursor.next()) {
		if ((cursor.kind === "word" || cursor.kind === "code") && cursor.depth === 0) {
			if (run === -1) run = cursor.start;
			runEnd = cursor.end;
			continue;
		}
		if (run !== -1) visit(run, runEnd);
		run = -1;
	}
	if (run !== -1) visit(run, runEnd);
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
 * Index of the first character at or after `at` that is neither JavaScript
 * whitespace nor inside a comment — the next character of code, what
 * separates two tokens of it, a no-break space as much as a space — or `to`
 * when none stands before it.
 */
export function skipTrivia(source: string, at: number, to = source.length): number {
	let i = skipWhile(source, at, isUnicodeSpaceCode);
	for (;;) {
		const afterComment = i < to ? skipComment(source, i, to) : -1;
		if (afterComment === -1) return Math.min(i, to);
		i = skipWhile(source, afterComment, isUnicodeSpaceCode);
	}
}

/**
 * Index of the last character before `at`, and not before `floor`, that is no
 * JavaScript whitespace, or `floor - 1` when there is none. It passes over no
 * comment, since no backward step can tell one: a {@link CodeCursor}'s
 * `before` passes over them, and a file's regions put each in its own region.
 */
export function prevNonSpaceIndex(source: string, at: number, floor = 0): number {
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
 * whitespace between ({@link skipTrivia}), so `{ "p-2" /* c *\/ : on }` is a
 * key.
 */
export function isObjectKeyAt(
	source: string,
	previous: number,
	keyEnd: number,
	from: number,
	to: number,
): boolean {
	const after = skipTrivia(source, keyEnd, to);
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

// ---------------------------------------------------------------------------
// Words of code, as a reader of an expression asks for one at an offset
// ---------------------------------------------------------------------------

/** A JavaScript identifier, as a pattern source: what {@link identifierAt} reads. */
export const IDENTIFIER_SOURCE = "[\\p{ID_Start}$_][\\p{ID_Continue}$]*";

/** A character that continues an identifier, as a pattern source. */
const ID_CONTINUE_SOURCE = "[\\p{ID_Continue}$]";

const IDENTIFIER_AT = new RegExp(IDENTIFIER_SOURCE, "uy");
const CONTINUES_WORD = new RegExp(`^${ID_CONTINUE_SOURCE}`, "u");
/** What a word that is that word follows: no identifier character, and no `.` that makes it a property. */
const ENDS_WORD_OR_PROPERTY = new RegExp(`(?:${ID_CONTINUE_SOURCE}|\\.)$`, "u");

/** The identifier that starts at `at` in `code`, or null when none does. */
export function identifierAt(code: string, at: number): string | null {
	IDENTIFIER_AT.lastIndex = at;
	return IDENTIFIER_AT.exec(code)?.[0] ?? null;
}

/**
 * Whether the word `word` stands at `at` as that word: inside no longer name,
 * and no property (`x.return`), so a keyword is read only where it is one.
 */
export function keywordAt(code: string, at: number, word: string): boolean {
	if (!code.startsWith(word, at)) return false;
	const before = code.slice(Math.max(0, at - 2), at);
	if (before !== "" && ENDS_WORD_OR_PROPERTY.test(before)) return false;
	const after = code.slice(at + word.length, at + word.length + 2);
	return after === "" || !CONTINUES_WORD.test(after);
}
