/**
 * CSS whitespace — space, tab and the three line breaks, and nothing wider —
 * as each reader of CSS text takes it, in one table, each reader a column: the
 * set itself (src/chars.ts, src/css/whitespace.ts) as a predicate and as a
 * pattern class, its trim, a class list's split, a value's words
 * (css/top-level.ts), a directive body's trim (directives/extract.ts), and a
 * CSS-wide keyword read through it (theme/color/color-mix.ts). A no-break
 * space, a vertical tab and the other Unicode spaces are part of the token
 * beside them to every reader, as a browser reads them; a change to one column
 * is then a decision, not an accident.
 */

import { describe, expect, it } from "vitest";
import { isCSSWhitespace } from "../../src/chars.js";
import { CSS_WHITESPACE_CLASS, cssWords, trimCSSWhitespace } from "../../src/css/whitespace.js";
import { topLevelCSSWords } from "../../src/css/top-level.js";
import { extractDirectives } from "../../src/directives/extract.js";
import { DISCARD } from "../../src/report.js";
import { mixColorAlpha } from "../../src/theme/color/color-mix.js";

const PATTERN = new RegExp(`^${CSS_WHITESPACE_CLASS}$`);

/** Each reader's answer to whether `ch` is CSS whitespace, read where it reads text. */
function readers(ch: string) {
	const [directive] = extractDirectives(`@color {${ch}a: b;${ch}}`, DISCARD);
	return {
		predicate: isCSSWhitespace(ch.charCodeAt(0)),
		pattern: PATTERN.test(ch),
		trim: trimCSSWhitespace(`${ch}a${ch}`) === "a",
		classes: cssWords(`a${ch}b`).length === 2,
		words: topLevelCSSWords(`a${ch}b`).length === 2,
		body: directive.body === "a: b;",
		keyword: mixColorAlpha(`${ch}inherit${ch}`, 50) === null,
	};
}

describe("a character, to each reader of CSS text", () => {
	// the character, and whether it is CSS whitespace
	const CHARACTERS: ReadonlyArray<readonly [string, boolean]> = [
		[" ", true],
		["\t", true],
		["\n", true],
		["\r", true],
		["\f", true],
		["\u00a0", false],
		["\v", false],
		["\u2003", false],
	];

	it.each(CHARACTERS)("%j: the readers' answers", (ch, whitespace) => {
		const answers = readers(ch);
		expect(answers).toEqual(
			Object.fromEntries(Object.keys(answers).map((reader) => [reader, whitespace])),
		);
	});

	it("is exactly CSS's five characters, as the predicate and as the pattern class", () => {
		const byPredicate: number[] = [];
		const byPattern: number[] = [];
		for (let code = 0; code <= 0xffff; code++) {
			if (isCSSWhitespace(code)) byPredicate.push(code);
			if (PATTERN.test(String.fromCharCode(code))) byPattern.push(code);
		}
		expect(byPredicate).toEqual([0x09, 0x0a, 0x0c, 0x0d, 0x20]);
		expect(byPattern).toEqual(byPredicate);
	});

	it("trims the CSS whitespace around every directive's body, whatever its type", () => {
		for (const type of ["color", "spacing", "utility x", "animate"]) {
			const [directive] = extractDirectives(`@${type} {\n\t\f a: b; \r\n}`, DISCARD);
			expect(directive.body, type).toBe("a: b;");
		}
	});
});

describe("trimming it", () => {
	it("trims a whole run, every character of the set in it", () => {
		expect(trimCSSWhitespace(" \t\n\r\f a b \f\r\n\t ")).toBe("a b");
	});
});

describe("a class list's classes", () => {
	// text, its classes: what HTML's ASCII whitespace separates, which is CSS's
	const CLASS_LISTS: ReadonlyArray<readonly [string, readonly string[]]> = [
		["flex p-4", ["flex", "p-4"]],
		[" \ta\nb\rc\fd  ", ["a", "b", "c", "d"]],
		["", []],
		// A no-break space, a vertical tab and the other Unicode spaces are part
		// of the class beside them, as a browser's `classList` reads them.
		["a\u00a0b c", ["a\u00a0b", "c"]],
		["a\vb", ["a\vb"]],
		["a\u2003b", ["a\u2003b"]],
		// Blind to brackets: a class holds no space, so a bracket keeps none whole.
		["content-['a b']", ["content-['a", "b']"]],
	];

	it.each(CLASS_LISTS)("%j", (text, classes) => {
		expect(cssWords(text)).toEqual(classes);
	});
});
