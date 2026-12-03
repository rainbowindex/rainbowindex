/**
 * The whitespace tests and the character codes the hand-written scanners
 * compare against: the class grammar, the CSS lexer and its readers, the JS
 * source walker, the object-literal reader, the `@apply` rewriters and `ri()`'s
 * class resolver. A leaf at the root of `src/`: it imports nothing, so every
 * area — and every bundle, the browser's included — can hold it.
 *
 * Two tables stay where they are. `vocabulary/math-operators.ts` names four of
 * its codes for the operator each one is in a math expression, not for the
 * character; and `css/escape.ts` spells the code points of the CSSOM
 * "serialize an identifier" algorithm in hex, as the specification does.
 */

// ---------------------------------------------------------------------------
// Whitespace
// ---------------------------------------------------------------------------
//
// Three sets, for three kinds of text, and each reader takes the one its text
// is written in:
//
// - The markup scanner and JSON separate tokens with ASCII `\s`
//   (`isWhitespaceCode`): space, and tab through carriage return. A class
//   list's classes are what HTML's ASCII whitespace separates, which is the
//   CSS set below (`classTokens`).
// - JavaScript code separates them with its own whitespace
//   (`isUnicodeSpaceCode`), which past ASCII is everything `\s` matches — a
//   no-break space, the byte-order mark, the other Unicode spaces and the two
//   line separators — and which ends an identifier (`isJSIdentifierCode`).
// - CSS separates them with CSS whitespace (`isCSSWhitespace`): space,
//   tab, and the three line breaks. Every reader of CSS text — a stylesheet, a
//   directive's prelude and body, a declaration, a value — trims, splits and
//   collapses by this set and nothing else. `String#trim` and `\s` also match
//   a no-break space, the vertical tab and the other Unicode spaces, which CSS
//   reads as part of the token beside them, so removing one changes what was
//   written rather than how it was laid out.

/** ASCII `\s`: space, or tab through carriage return. */
export function isWhitespaceCode(code: number): boolean {
	return code === 32 || (code >= 9 && code <= 13);
}

/**
 * CSS whitespace — space, tab, line feed, carriage return, form feed — as a
 * regular-expression character class. A pattern that has to name it splices it
 * into a `RegExp` source, as `css/names.ts`'s `CSS_NAME_CLASS` is spliced for a
 * name. {@link isCSSWhitespace} answers for a code, and a test holds the two to
 * one set (`__tests__/css/canonical-reader-consumers.test.ts`).
 */
export const CSS_WHITESPACE_CLASS = String.raw`[ \t\n\r\f]`;

/**
 * {@link CSS_WHITESPACE_CLASS}'s characters without the brackets, to splice
 * into a character class that holds others too: `[${CSS_WHITESPACE_CHARS},]`
 * is CSS whitespace or a comma.
 */
export const CSS_WHITESPACE_CHARS = CSS_WHITESPACE_CLASS.slice(1, -1);

/** Whether a character code is a CSS line break: line feed, carriage return or form feed. */
export function isCSSLineBreak(code: number): boolean {
	return code === CC_NEWLINE || code === CC_RETURN || code === CC_FORM_FEED;
}

/** Whether a character code is CSS whitespace: {@link CSS_WHITESPACE_CLASS}'s set. */
export function isCSSWhitespace(code: number): boolean {
	return code === CC_SPACE || code === CC_TAB || isCSSLineBreak(code);
}

/** `text` without the CSS whitespace at either end: the trim for CSS text. */
export function trimCSSWhitespace(text: string): string {
	return trimCSSWhitespaceEnd(trimCSSWhitespaceStart(text));
}

/** `text` without the CSS whitespace at its start. */
export function trimCSSWhitespaceStart(text: string): string {
	const start = skipWhile(text, 0, isCSSWhitespace);
	return start === 0 ? text : text.slice(start);
}

/** `text` without the CSS whitespace at its end. */
export function trimCSSWhitespaceEnd(text: string): string {
	const last = skipWhileBack(text, text.length - 1, isCSSWhitespace);
	return last === text.length - 1 ? text : text.slice(0, last + 1);
}

/** Runs of CSS whitespace. */
const CSS_WHITESPACE_RUN_RE = new RegExp(`${CSS_WHITESPACE_CLASS}+`, "g");

/** `text` with each run of CSS whitespace written as one space. */
export function collapseCSSWhitespace(text: string): string {
	return text.replace(CSS_WHITESPACE_RUN_RE, " ");
}

/** `text` on one line: each run of CSS whitespace one space, and none at either edge. */
export function oneLine(text: string): string {
	return trimCSSWhitespace(collapseCSSWhitespace(text));
}

/**
 * The words of CSS text: what runs of CSS whitespace separate, none of them
 * empty. Blind to strings and brackets, so it is for text that holds neither —
 * a class list, a list of keywords. A value's words, where a call or a string
 * is one word, are css/top-level.ts' `topLevelCSSWords`.
 */
export function cssWords(text: string): string[] {
	return text.split(CSS_WHITESPACE_RUN_RE).filter((word) => word !== "");
}

/**
 * The classes of a class list, as a `class` attribute, `classList`, `@apply`
 * and `@source inline()` read one: what runs of ASCII whitespace separate —
 * HTML's set, which is CSS's ({@link isCSSWhitespace}) — none of them empty. A
 * no-break space, a vertical tab or another Unicode space is part of the class
 * beside it, so `"a\u00a0b"` is one class, which matches no rule the compiler
 * writes, rather than two.
 *
 * The one split of a class list: `ri()`'s inputs (`merge/inputs.ts`),
 * `compileClasses` (`engine/index.ts`), `@apply` and `@source inline()`
 * (directives/), and the scanner's class lists all read through it.
 */
export function classTokens(text: string): string[] {
	return cssWords(text);
}

/** The index of the first character at or after `from` whose code `skip` refuses, or `text.length`. */
export function skipWhile(text: string, from: number, skip: (code: number) => boolean): number {
	let i = from;
	while (i < text.length && skip(text.charCodeAt(i))) i++;
	return i;
}

/**
 * {@link skipWhile} backwards: the index of the last character at or before
 * `from` whose code `skip` refuses, or `floor` when every one down to just
 * above it is skipped. `floor` is never read; `-1` walks to the start.
 */
export function skipWhileBack(
	text: string,
	from: number,
	skip: (code: number) => boolean,
	floor = -1,
): number {
	let i = from;
	while (i > floor && skip(text.charCodeAt(i))) i--;
	return i;
}

// ---------------------------------------------------------------------------
// Character codes
// ---------------------------------------------------------------------------

// One list, so a scanner cannot mistype a code another one spells correctly.
export const CC_TAB = 9;
export const CC_NEWLINE = 10;
const CC_FORM_FEED = 12;
export const CC_RETURN = 13;
export const CC_SPACE = 32;
export const CC_BANG = 33;
export const CC_QUOTE_DOUBLE = 34;
export const CC_DOLLAR = 36;
export const CC_PERCENT = 37;
export const CC_QUOTE_SINGLE = 39;

/** Whether `code` opens a string: `"` or `'`, the two quotes CSS and JavaScript both read. */
export function isQuoteCode(code: number): boolean {
	return code === CC_QUOTE_DOUBLE || code === CC_QUOTE_SINGLE;
}
export const CC_PAREN_OPEN = 40;
export const CC_PAREN_CLOSE = 41;
export const CC_STAR = 42;
export const CC_PLUS = 43;
export const CC_AMPERSAND = 38;
export const CC_COMMA = 44;
export const CC_HYPHEN = 45;
export const CC_DOT = 46;
export const CC_SLASH = 47;
const CC_DIGIT_0 = 48;
const CC_DIGIT_9 = 57;
export const CC_COLON = 58;
export const CC_SEMICOLON = 59;
export const CC_LESS_THAN = 60;
export const CC_EQUALS = 61;
export const CC_GREATER_THAN = 62;
export const CC_QUESTION = 63;
export const CC_AT = 64;
const CC_UPPER_A = 65;
export const CC_UPPER_E = 69;
const CC_UPPER_F = 70;
const CC_UPPER_Z = 90;
export const CC_BRACKET_OPEN = 91;
export const CC_BACKSLASH = 92;
export const CC_BRACKET_CLOSE = 93;
export const CC_UNDERSCORE = 95;
export const CC_BACKTICK = 96;
const CC_LOWER_A = 97;
export const CC_LOWER_E = 101;
const CC_LOWER_F = 102;
const CC_LOWER_Z = 122;
export const CC_BRACE_OPEN = 123;
export const CC_BRACE_CLOSE = 125;
export const CC_TILDE = 126;
/** The last ASCII code: every code above it is outside ASCII. */
export const CC_ASCII_MAX = 127;

// ---------------------------------------------------------------------------
// Character classes
// ---------------------------------------------------------------------------
//
// The ASCII ranges a scanner tests, each written once, so a reader names the
// class it means rather than re-spelling the range beside the codes.

/** Whether a character code is an ASCII digit. */
export function isDigitCode(code: number): boolean {
	return code >= CC_DIGIT_0 && code <= CC_DIGIT_9;
}

/** Whether a character code is an ASCII capital, `A` to `Z`. */
function isUpperCode(code: number): boolean {
	return code >= CC_UPPER_A && code <= CC_UPPER_Z;
}

/** Whether a character code is an ASCII small letter, `a` to `z`. */
export function isLowerCode(code: number): boolean {
	return code >= CC_LOWER_A && code <= CC_LOWER_Z;
}

/** Whether `code` is an ASCII letter. */
export function isLetterCode(code: number): boolean {
	return isUpperCode(code) || isLowerCode(code);
}

/** Whether a character code is an ASCII hex digit: `0`–`9`, `a`–`f` or `A`–`F`. */
export function isHexDigitCode(code: number): boolean {
	return (
		isDigitCode(code) ||
		(code >= CC_UPPER_A && code <= CC_UPPER_F) ||
		(code >= CC_LOWER_A && code <= CC_LOWER_F)
	);
}

/** How far an ASCII capital's code is below its small letter's. */
const ASCII_CASE_OFFSET = CC_LOWER_A - CC_UPPER_A;

/**
 * `text` with its ASCII capitals lowered and nothing else touched: how CSS
 * compares a keyword, a function's name, a property's and a unit, ASCII
 * case-insensitively. `String#toLowerCase` folds past ASCII as well — the
 * Kelvin sign U+212A to `k`, so `bacKwards` written with one would read as
 * `backwards`, and `İ` to two code units — which CSS does not. `text` itself
 * when it holds no capital, as most CSS text does.
 *
 * The one fold for CSS text: css/keywords.ts' `keyword()` is this, and no
 * reader compares CSS text through `toLowerCase()`.
 */
export function asciiLowercase(text: string): string {
	let i = 0;
	while (i < text.length && !isUpperCode(text.charCodeAt(i))) i++;
	if (i === text.length) return text;
	let out = text.slice(0, i);
	for (; i < text.length; i++) {
		const code = text.charCodeAt(i);
		out += isUpperCode(code) ? String.fromCharCode(code + ASCII_CASE_OFFSET) : text[i];
	}
	return out;
}

// ---------------------------------------------------------------------------
// JavaScript
// ---------------------------------------------------------------------------

/** What `\s` matches past ASCII: JavaScript's whitespace there, and the Unicode spaces. */
const JS_WHITESPACE_RE = /\s/;

/**
 * Whether a character code is what `\s` matches, the Unicode spaces included:
 * JavaScript's whitespace, and any space in front of a CSS at-rule.
 */
export function isUnicodeSpaceCode(code: number): boolean {
	return code > CC_ASCII_MAX
		? JS_WHITESPACE_RE.test(String.fromCharCode(code))
		: isWhitespaceCode(code);
}

/** U+2028 LINE SEPARATOR: a line terminator in JavaScript, and a line end to a reader that counts lines. */
const CC_LINE_SEPARATOR = 0x2028;
/** U+2029 PARAGRAPH SEPARATOR: as {@link CC_LINE_SEPARATOR}. */
const CC_PARAGRAPH_SEPARATOR = 0x2029;

/**
 * Whether a character code ends a line, as JavaScript reads one: what a `'` or
 * `"` literal, a regular expression and a `//` comment may not run past — a
 * line feed, a carriage return, or the Unicode line and paragraph separators.
 * The scanner's long-line guard counts lines by the same four.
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
 * JavaScript whitespace ends one, a no-break space included. The one rule for
 * a keyword's edges (js/scan.ts) and an object key
 * (js/object-literal.ts).
 */
export function isJSIdentifierCode(code: number): boolean {
	if (code > CC_ASCII_MAX) return !JS_WHITESPACE_RE.test(String.fromCharCode(code));
	return isLetterCode(code) || isDigitCode(code) || code === CC_UNDERSCORE || code === CC_DOLLAR;
}
