// ---------------------------------------------------------------------------
// Assigned values — what a `class=` or `className:` site is given
// ---------------------------------------------------------------------------
// After a site's `=` or `:` stands its value: a quoted class list, a template
// or bracketed expression, or a bare word. Where a quoted one ends is the
// region's rule (regions.ts) — markup's in a tag or a string, JavaScript's in
// code — so `class="flex\n  gap-2"` spans its lines in a template and a
// stray quote in code takes no more than its line.

import {
	CC_BACKTICK,
	CC_BRACE_CLOSE,
	CC_BRACKET_CLOSE,
	CC_COMMA,
	CC_PAREN_CLOSE,
	CC_QUOTE_DOUBLE,
	CC_QUOTE_SINGLE,
	CC_SEMICOLON,
	isUnicodeSpaceCode,
	isWhitespaceCode,
	skipWhile,
} from "../chars.js";
import { literalTextEnd, type ScriptText } from "../js/cursor.js";
import { closerOf, closingQuote, findMatchingBracket } from "../js/scan.js";
import { closingMarkupQuote } from "./region-reader.js";
import type { Site } from "./sites.js";

/**
 * What separates a site from its value, and ends a bare one, where the site
 * stands: markup's ASCII whitespace in a tag or a literal, JavaScript's — a
 * no-break space as much as a space — in code.
 */
function spaceOf(site: Site): (code: number) => boolean {
	return site.rule === "markup" ? isWhitespaceCode : isUnicodeSpaceCode;
}

/** Where the value after the site whose `=` or `:` ends just before `start` begins: past the whitespace `site` reads. */
export function valueStartAfter(source: string, start: number, site: Site): number {
	return skipWhile(source, start, spaceOf(site));
}

/** True at value terminators in readAssignedValue: the site's whitespace, `,` `;` `)` `}` `]`. */
function isValueTerminatorCode(code: number, isSpace: (code: number) => boolean): boolean {
	return (
		isSpace(code) ||
		code === CC_COMMA ||
		code === CC_SEMICOLON ||
		code === CC_PAREN_CLOSE ||
		code === CC_BRACE_CLOSE ||
		code === CC_BRACKET_CLOSE
	);
}

/** The value assigned after a `class=`/`className:` match — see {@link readAssignedValue}. */
export interface AssignedValue {
	/** The value's text: a quoted string's contents, a template with its backticks, a bracketed expression's body, or a bare word. */
	value: string;
	/** Index of the value's last character in the source. */
	end: number;
	/** Where `value` starts in the source. */
	valueStart: number;
	/** Whether the value IS a class list — a plain quoted string, or a bare word
	 *  in markup — rather than code a visitor has to read. A template or a
	 *  bracketed value may hold interpolations or expressions, and a bare word
	 *  in code is an identifier, so only the caller's visitor can say what
	 *  inside those is a class. */
	isClassList: boolean;
}

/**
 * The value assigned after the site whose `=` or `:` ends just before `start`,
 * read as `site` says — by its quote rule, and ending by `site.to` — or null
 * when there is none: nothing before `site.to`, or a bracket that does not
 * close by then. A quoted value that does not close runs to its rule's end:
 * its line in code, `site.to` in markup. A template or a bracket is walked with
 * the file's JSX elements (`text.jsx`), so an apostrophe in one closes nothing.
 */
export function readAssignedValue(
	{ source, jsx }: ScriptText,
	start: number,
	site: Site,
): AssignedValue | null {
	const i = valueStartAfter(source, start, site);
	if (i >= site.to) return null;
	const code = source.charCodeAt(i);

	if (code === CC_QUOTE_SINGLE || code === CC_QUOTE_DOUBLE) {
		// The closing quote, or -1; and where the value's text ends either way.
		const markup = site.rule === "markup";
		const close = markup
			? closingMarkupQuote(source, i, site.to)
			: closingQuote(source, i, site.to);
		const cutOff = markup ? site.to : literalTextEnd(source, i, site.to);
		const valueEnd = close === -1 ? cutOff : close;
		return {
			value: source.slice(i + 1, valueEnd),
			end: close === -1 ? valueEnd - 1 : close,
			valueStart: i + 1,
			isClassList: true,
		};
	}

	// A template literal keeps its backticks, so the visitor reads one literal, as
	// it reads the quoted spelling, and `hover:` in it is no object key. `valueStart`
	// is the backtick, so every span the visitor reports points at the original text.
	if (code === CC_BACKTICK) {
		const close = closingQuote(source, i, source.length, jsx);
		const end = close === -1 ? source.length - 1 : close;
		if (end >= site.to) return null;
		return {
			value: source.slice(i, Math.min(end + 1, source.length)),
			end,
			valueStart: i,
			isClassList: false,
		};
	}

	if (closerOf(code) !== -1) {
		const end = findMatchingBracket(source, i, site.to, jsx);
		if (end === -1) return null;
		return { value: source.slice(i + 1, end), end, valueStart: i + 1, isClassList: false };
	}

	// An unquoted, undelimited value. In markup it is a class list, `class=flex`;
	// in code it is an identifier, `className: string`.
	const isSpace = spaceOf(site);
	let end = i;
	while (end < site.to && !isValueTerminatorCode(source.charCodeAt(end), isSpace)) end++;
	return {
		value: source.slice(i, end),
		end: end - 1,
		valueStart: i,
		isClassList: site.rule === "markup",
	};
}
