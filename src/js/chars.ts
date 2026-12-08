// ---------------------------------------------------------------------------
// JavaScript characters — the lexical classes of the JavaScript reader
// ---------------------------------------------------------------------------
// What a character is to JavaScript, where the answer differs from the shared
// sets of src/chars.ts: what continues an identifier, the three quotes that
// open a literal, the brackets and the closer each one waits for, a word, where
// a line ends and the whitespace that keeps to one. A leaf of js/: it reads
// only src/chars.ts.

import {
	CC_ASCII_MAX,
	CC_BACKTICK,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_DOLLAR,
	CC_NEWLINE,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	CC_RETURN,
	CC_UNDERSCORE,
	isDigitCode,
	isLetterCode,
	isQuoteCode,
	isUnicodeSpaceCode,
	skipWhile,
} from "../chars.js";

/** U+2028 LINE SEPARATOR: a line terminator in JavaScript, and a line end to a reader that counts lines. */
const CC_LINE_SEPARATOR = 0x2028;
/** U+2029 PARAGRAPH SEPARATOR: as {@link CC_LINE_SEPARATOR}. */
const CC_PARAGRAPH_SEPARATOR = 0x2029;

/**
 * Whether a character code ends a line, as JavaScript reads one: what a `'` or
 * `"` literal, a regular expression and a `//` comment may not run past — a
 * line feed, a carriage return, or the Unicode line and paragraph separators.
 */
export function isLineTerminatorCode(code: number): boolean {
	return (
		code === CC_NEWLINE ||
		code === CC_RETURN ||
		code === CC_LINE_SEPARATOR ||
		code === CC_PARAGRAPH_SEPARATOR
	);
}

/** Whether a character code is JavaScript whitespace that keeps to its line: a space, a tab, a no-break space. */
export function isLineSpaceCode(code: number): boolean {
	return isUnicodeSpaceCode(code) && !isLineTerminatorCode(code);
}

/**
 * Whether a character code continues a JavaScript identifier, as the scanners
 * read one: an ASCII letter, digit, `_` or `$`, or anything past ASCII but
 * whitespace. Wider than the language's own rule past ASCII, because a reader
 * here only has to find where a name ends, and as narrow at that end:
 * JavaScript whitespace ends one, a no-break space included.
 */
export function isJSIdentifierCode(code: number): boolean {
	if (code > CC_ASCII_MAX) return !isUnicodeSpaceCode(code);
	return isLetterCode(code) || isDigitCode(code) || code === CC_UNDERSCORE || code === CC_DOLLAR;
}

/** `'`, `"` or `` ` ``: a quote that opens a JavaScript literal, a template's included. */
export function isJSQuoteCode(code: number): boolean {
	return isQuoteCode(code) || code === CC_BACKTICK;
}

/** Each bracket that opens, and the one that closes it. */
export const BRACKETS: ReadonlyMap<number, number> = new Map([
	[CC_PAREN_OPEN, CC_PAREN_CLOSE],
	[CC_BRACKET_OPEN, CC_BRACKET_CLOSE],
	[CC_BRACE_OPEN, CC_BRACE_CLOSE],
]);

/** The bracket that closes the one `code` opens — `(`, `[`, `{` — or -1 when `code` opens none. */
export function closerOf(code: number): number {
	return BRACKETS.get(code) ?? -1;
}

/** Whether `code` is a bracket that closes: `)`, `]` or `}`. */
export function isCloserCode(code: number): boolean {
	return code === CC_PAREN_CLOSE || code === CC_BRACKET_CLOSE || code === CC_BRACE_CLOSE;
}

/**
 * Index just past the word at `at`: a run of identifier characters
 * (`isJSIdentifierCode`), a name, a keyword or a number. `at` itself when no
 * word starts there. A `CodeCursor`'s "word" token is such a run.
 */
export function wordEnd(source: string, at: number): number {
	return skipWhile(source, at, isJSIdentifierCode);
}

/**
 * Whether `word` is a name a bare object key gives a class: one word
 * ({@link wordEnd}), and no number. `flex` in `{ flex: on }` is one; `10` in
 * `{ 10: on }` names a property and no class, and `p-2` is no word at all.
 */
export function isClassKeyName(word: string): boolean {
	return word !== "" && !isDigitCode(word.charCodeAt(0)) && wordEnd(word, 0) === word.length;
}

/**
 * The four characters `isLineTerminatorCode` answers yes to, as a character
 * class: a search for the next one is the regular expression engine's, which
 * outruns a loop over every character of a long line.
 */
const LINE_TERMINATOR_RE = /[\n\r\u2028\u2029]/g;

/**
 * Index of the line terminator at or after `from` — a line feed, a carriage
 * return, or a Unicode line or paragraph separator (`isLineTerminatorCode`) —
 * or the end of `source`: where JavaScript ends a line, and with it a `//`
 * comment.
 */
export function lineEndAt(source: string, from: number): number {
	LINE_TERMINATOR_RE.lastIndex = from;
	return LINE_TERMINATOR_RE.exec(source)?.index ?? source.length;
}
