/**
 * What stands outside every bracket in CSS as written, over the walk
 * (css/lexer.ts): splitting a value, finding the first of a character, a directive
 * body's top-level blocks, and a value's words.
 *
 * A word is what CSS whitespace separates outside every bracket, so
 * `rgb(0 0 0 / 0.1)` and `"Segoe UI"` are one word each. The shadow grammar
 * (utilities/effects/shadow-layer.ts) and the `@animate`, `@font` and `@color` values take their
 * words from here.
 */

import { CC_BACKSLASH, CC_BRACE_OPEN, isCSSWhitespace, trimCSSWhitespace } from "../chars.js";
import { blank } from "../text.js";
import { closingBrace, firstStop, type LexOptions, stopsAt, VALUE_TEXT, walk } from "./lexer.js";

const BRACES = stopsAt("{}");

/** Whether a character stands outside every bracket: the top level the readers below mean. */
const atTopLevel = (parens: number, brackets: number, braces: number): boolean =>
	parens + brackets + braces === 0;

/** `[start, end)` of a piece of a text. */
export type Span = readonly [start: number, end: number];

/**
 * Where each part {@link splitTopLevel} cuts stands in `input`: the offsets a
 * reader that has to point back into the text keeps, and slices.
 */
export function splitTopLevelSpans(input: string, separator: string, options: LexOptions): Span[] {
	const parts: Span[] = [];
	let start = 0;
	walk(
		input,
		0,
		(_code, i, parens, brackets, braces) => {
			if (!atTopLevel(parens, brackets, braces)) return;
			parts.push([start, i]);
			start = i + 1;
		},
		{ ...options, stops: stopsAt(separator) },
	);
	parts.push([start, input.length]);
	return parts;
}

/** Split on `separator` where it is outside comments, strings and brackets. */
export function splitTopLevel(input: string, separator: string, options: LexOptions): string[] {
	return splitTopLevelSpans(input, separator, options).map(([start, end]) =>
		input.slice(start, end),
	);
}

/** `span` with the CSS whitespace at either edge of `text`'s slice of it left out. */
export function trimSpan(text: string, [start, end]: Span): Span {
	let from = start;
	let to = end;
	while (from < to && isCSSWhitespace(text.charCodeAt(from))) from++;
	while (to > from && isCSSWhitespace(text.charCodeAt(to - 1))) to--;
	return [from, to];
}

/**
 * A value's comma-separated items, each trimmed, an empty one left out: `order:
 * base, utilities`. Read as a value unless `lex` says otherwise: a call's
 * arguments in a stylesheet body read as the stylesheet does.
 */
export function commaList(value: string, lex: LexOptions = VALUE_TEXT): string[] {
	return splitTopLevel(value, ",", lex)
		.map(trimCSSWhitespace)
		.filter((item) => item !== "");
}

/**
 * Index of the first `char` outside strings and brackets, or -1 — the first
 * place {@link splitTopLevel} would split. Shared by the value splitters —
 * `@color` light-dark pairs, `@text` comma pairs, `@font` stacks — so
 * `clamp(2rem, 5vw, 4rem)` never splits at an inner comma. A value has no line
 * comments.
 */
export function topLevelIndexOf(str: string, char: string): number {
	return firstStop(str, 0, char, VALUE_TEXT, atTopLevel);
}

/**
 * `body` with every top-level `{ … }` interior blanked ({@link blank}), so a
 * match inside one — an `!important` in a keyframe, an `order` in a nested
 * rule — is never read as a top-level statement. The braces stay as written
 * and every offset is preserved. The tail after a `{` that never closes is
 * copied untouched: the body readers treat it as unterminated, so a rewrite
 * must neither alter nor duplicate it.
 */
export function blankBlocks(body: string, options: LexOptions): string {
	let out = "";
	let at = 0;
	walk(
		body,
		0,
		(code, i) => {
			if (code !== CC_BRACE_OPEN) return undefined;
			const close = closingBrace(body, i, options);
			if (close === -1) return true;
			out += body.slice(at, i + 1) + blank(body.slice(i + 1, close));
			at = close;
			return close + 1;
		},
		{ ...options, stops: BRACES },
	);
	return out + body.slice(at);
}

/** What separates a value's words besides CSS whitespace. */
export interface WordOptions {
	/**
	 * ASCII characters that separate words as whitespace does and belong to
	 * none — the `,` between an animation's layers, or a weight list's.
	 */
	readonly separators?: string;
}

/**
 * Where each top-level word of `text` is: the runs CSS whitespace and
 * `separators` separate outside every parenthesis, bracket and brace.
 *
 * A call is one word, its argument included — `var(--x, 1px)` — and so is a
 * string with whatever touches it: `"Segoe UI"` is one word and so is
 * `a"b c"`. An escaped space is part of its word. A comment is walked over,
 * so no word starts or ends in one — though every reader today hands this
 * text over with its comments already removed. A bracket that never closes
 * holds the rest of the text, as it does for every splitter here.
 */
export function topLevelCSSWordSpans(text: string, options: WordOptions = {}): Span[] {
	const words: Span[] = [];
	const separators = options.separators === undefined ? undefined : stopsAt(options.separators);
	let start = -1;
	let end = 0;
	walk(
		text,
		0,
		(code, i, parens, brackets, braces) => {
			if (
				atTopLevel(parens, brackets, braces) &&
				(isCSSWhitespace(code) || separators?.[code] === 1)
			) {
				if (start !== -1) words.push([start, end]);
				start = -1;
				return undefined;
			}
			if (start === -1) start = i;
			// The walk hands over an escape's backslash, not the character after it.
			end = Math.min(code === CC_BACKSLASH ? i + 2 : i + 1, text.length);
			return undefined;
		},
		{
			...VALUE_TEXT,
			// A string is walked over rather than handed to the visitor, so it
			// opens a word here, or carries on the one it touches.
			string: (stringStart, stringEnd) => {
				if (start === -1) start = stringStart;
				end = stringEnd;
			},
		},
	);
	if (start !== -1) words.push([start, end]);
	return words;
}

/** {@link topLevelCSSWordSpans}' words, as text. */
export function topLevelCSSWords(text: string, options?: WordOptions): string[] {
	return topLevelCSSWordSpans(text, options).map(([start, end]) => text.slice(start, end));
}
