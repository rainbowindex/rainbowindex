/**
 * CSS text by its whitespace: the trims, the collapse and the split every
 * reader of CSS text runs, and CSS whitespace as a regular-expression class
 * for a pattern that splices it in. The set is chars.ts' `isCSSWhitespace` —
 * space, tab, line feed, carriage return, form feed — and nothing past it, so
 * a no-break space or a vertical tab stays part of the token beside it.
 */

import { isCSSWhitespace, skipWhile, skipWhileBack } from "../chars.js";

/**
 * CSS whitespace — space, tab, line feed, carriage return, form feed — as a
 * regular-expression character class, for a pattern that has to name it to
 * splice into its `RegExp` source. {@link isCSSWhitespace} answers for a code,
 * over the same set.
 */
export const CSS_WHITESPACE_CLASS = String.raw`[ \t\n\r\f]`;

/**
 * {@link CSS_WHITESPACE_CLASS}'s characters without the brackets, to splice
 * into a character class that holds others too: `[${CSS_WHITESPACE_CHARS},]`
 * is CSS whitespace or a comma.
 */
export const CSS_WHITESPACE_CHARS = CSS_WHITESPACE_CLASS.slice(1, -1);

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
 * a list of keywords, or a class list, whose classes HTML's ASCII whitespace
 * separates, which is the same set. A no-break space, a vertical tab or
 * another Unicode space is part of the word beside it, so `"a\u00a0b"` is one
 * class, which matches no rule the compiler writes, rather than two. A value's
 * words, where a call or a string is one word, are a top-level reading's.
 */
export function cssWords(text: string): string[] {
	return text.split(CSS_WHITESPACE_RUN_RE).filter((word) => word !== "");
}
