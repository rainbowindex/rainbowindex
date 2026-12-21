/**
 * The character codes the hand-written scanners compare against, the classes
 * they test a code for, and the whitespace sets. A leaf at the root of `src/`:
 * it imports nothing, so every area — and every bundle, the browser's
 * included — can hold it.
 *
 * A code is named here once, so a scanner cannot mistype one another spells
 * correctly. A table that names a code for what it means rather than for the
 * character — an operator in a math expression, a code point an algorithm
 * spells in hex — stays with that meaning.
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
//   CSS set below.
// - JavaScript code separates them with its own whitespace
//   (`isUnicodeSpaceCode`), which past ASCII is everything `\s` matches — a
//   no-break space, the byte-order mark, the other Unicode spaces and the two
//   line separators — and which ends an identifier.
// - CSS separates them with CSS whitespace (`isCSSWhitespace`): space, tab,
//   and the three line breaks. Every reader of CSS text — a stylesheet, a
//   directive's prelude and body, a declaration, a value — trims, splits and
//   collapses by this set (css/whitespace.ts) and nothing else. `String#trim`
//   and `\s` also match a no-break space, the vertical tab and the other
//   Unicode spaces, which CSS reads as part of the token beside them, so
//   removing one changes what was written rather than how it was laid out.

/** ASCII `\s`: space, or tab through carriage return. */
export function isWhitespaceCode(code: number): boolean {
	return code === 32 || (code >= 9 && code <= 13);
}

/** Whether a character code is a CSS line break: line feed, carriage return or form feed. */
export function isCSSLineBreak(code: number): boolean {
	return code === CC_NEWLINE || code === CC_RETURN || code === CC_FORM_FEED;
}

/** Whether a character code is CSS whitespace: space, tab, line feed, carriage return or form feed. */
export function isCSSWhitespace(code: number): boolean {
	return code === CC_SPACE || code === CC_TAB || isCSSLineBreak(code);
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

/** NUL, which CSS reads as U+FFFD. */
export const CC_NUL = 0;
export const CC_TAB = 9;
export const CC_NEWLINE = 10;
const CC_FORM_FEED = 12;
export const CC_RETURN = 13;
export const CC_SPACE = 32;
export const CC_BANG = 33;
export const CC_QUOTE_DOUBLE = 34;
export const CC_HASH = 35;
export const CC_DOLLAR = 36;
export const CC_PERCENT = 37;
export const CC_AMPERSAND = 38;
export const CC_QUOTE_SINGLE = 39;
export const CC_PAREN_OPEN = 40;
export const CC_PAREN_CLOSE = 41;
export const CC_STAR = 42;
export const CC_PLUS = 43;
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

/** Whether `code` is `"` or `'`: a quote that opens a string in CSS, and one of the three that do in JavaScript. */
export function isQuoteCode(code: number): boolean {
	return code === CC_QUOTE_DOUBLE || code === CC_QUOTE_SINGLE;
}

/** How far an ASCII capital's code is below its small letter's. */
const ASCII_CASE_OFFSET = CC_LOWER_A - CC_UPPER_A;

/**
 * `text` with its ASCII capitals lowered and nothing else touched: how CSS
 * compares a keyword, a function's name, a property's and a unit — ASCII
 * case-insensitively — and how HTML compares a tag name. `String#toLowerCase`
 * folds past ASCII as well — the Kelvin sign U+212A to `k`, so `bacKwards`
 * written with one would read as `backwards`, and `İ` to two code units —
 * which neither does. `text` itself when it holds no capital, as most CSS text
 * does.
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
// Unicode spaces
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
