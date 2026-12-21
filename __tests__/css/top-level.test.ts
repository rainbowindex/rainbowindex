/**
 * What stands outside every bracket in CSS as written (src/css/top-level.ts):
 * a value split at a separator, its comma list, a directive body's top-level
 * blocks, and a value's top-level words, with each word's call (css/calls.ts)
 * as a column of the words' table.
 *
 * The directives and the shadow grammar split a value into words through this
 * reader, so none of them cuts inside a `var()`, takes a string apart, or
 * reads `light-dark (…)` as a call. The edges are pinned here: a string, an
 * escape, a comment, a nested or unclosed call, a space before the `(`, a
 * separator. Where a comma at some depth stands to each splitter is
 * css/nesting.test.ts' table.
 */

import { describe, expect, it, test } from "vitest";
import { callAt } from "../../src/css/calls.js";
import { DIRECTIVE_TEXT, STYLESHEET, VALUE_TEXT } from "../../src/css/lexer.js";
import {
	blankBlocks,
	commaList,
	splitTopLevelSpans,
	topLevelCSSWords,
	topLevelCSSWordSpans,
	trimSpan,
} from "../../src/css/top-level.js";
import { spanned } from "../helpers/kit/spans.js";

/** The name of each word of `text`, cut at commas too, that is one call — `-` for one that is not. */
function callsAmong(text: string): string[] {
	return topLevelCSSWordSpans(text, { separators: "," }).map(([start, end]) => {
		const call = callAt(text, start);
		return call?.end === end ? call.name : "-";
	});
}

describe("a value's top-level words", () => {
	// text, its words, its words cut at `,` too, which of those is a call
	const WORDS: ReadonlyArray<
		readonly [string, readonly string[], readonly string[], readonly string[]]
	> = [
		[
			"0 4px rgb(0 0 0 / 0.1)",
			["0", "4px", "rgb(0 0 0 / 0.1)"],
			["0", "4px", "rgb(0 0 0 / 0.1)"],
			["-", "-", "rgb"],
		],
		[" \ta\n\rb\f ", ["a", "b"], ["a", "b"], ["-", "-"]],
		// A no-break space is no CSS whitespace: it is part of the word.
		["a\u00a0b c", ["a\u00a0b", "c"], ["a\u00a0b", "c"], ["-", "-"]],
		// A string is one word with whatever touches it, quotes included.
		['"Segoe UI" 90%', ['"Segoe UI"', "90%"], ['"Segoe UI"', "90%"], ["-", "-"]],
		['a"b c" d', ['a"b c"', "d"], ['a"b c"', "d"], ["-", "-"]],
		['"a, b"c', ['"a, b"c'], ['"a, b"c'], ["-"]],
		["'open b", ["'open b"], ["'open b"], ["-"]],
		// An escaped space is the word's.
		["a\\ b c", ["a\\ b", "c"], ["a\\ b", "c"], ["-", "-"]],
		// A comment is walked over: no word starts or ends in one.
		["a /* x y */ b", ["a", "b"], ["a", "b"], ["-", "-"]],
		["a/* x */b", ["a/* x */b"], ["a/* x */b"], ["-"]],
		["/* x */", [], [], []],
		// A call is one word, its commas and spaces its own.
		["var(--a, 300) 700", ["var(--a, 300)", "700"], ["var(--a, 300)", "700"], ["var", "-"]],
		["f(a, g(b c)) d", ["f(a, g(b c))", "d"], ["f(a, g(b c))", "d"], ["f", "-"]],
		['f(")") x', ['f(")")', "x"], ['f(")")', "x"], ["f", "-"]],
		["f(/* ) */ a) x", ["f(/* ) */ a)", "x"], ["f(/* ) */ a)", "x"], ["f", "-"]],
		["f(\\)) x", ["f(\\))", "x"], ["f(\\))", "x"], ["f", "-"]],
		// Brackets and braces hold their words as parentheses do.
		["[a b] {c d} e", ["[a b]", "{c d}", "e"], ["[a b]", "{c d}", "e"], ["-", "-", "-"]],
		// The walk counts each kind apart, so the first `)` closes the call and the
		// `[` still holds the word: the word runs past the call, and is none.
		["f([)]) x", ["f([)])", "x"], ["f([)])", "x"], ["-", "-"]],
		// One that never closes holds the rest; a stray closer is part of its word.
		["steps(4 end", ["steps(4 end"], ["steps(4 end"], ["-"]],
		["a) b", ["a)", "b"], ["a)", "b"], ["-", "-"]],
		// No call with a space before its `(`: a word, and a group.
		["URL(x) url (x)", ["URL(x)", "url", "(x)"], ["URL(x)", "url", "(x)"], ["url", "-", "-"]],
		// A separator splits only where it is named, and is no word.
		["a,b , c", ["a,b", ",", "c"], ["a", "b", "c"], ["-", "-", "-"]],
		[
			"cubic-bezier(0, 0, 1, 1),spin 1s",
			["cubic-bezier(0, 0, 1, 1),spin", "1s"],
			["cubic-bezier(0, 0, 1, 1)", "spin", "1s"],
			["cubic-bezier", "-", "-"],
		],
		["'a,b',c", ["'a,b',c"], ["'a,b'", "c"], ["-", "-"]],
	];

	it.each(WORDS)("%j: the readers' answers", (text, words, cut, calls) => {
		expect({
			words: topLevelCSSWords(text),
			cut: topLevelCSSWords(text, { separators: "," }),
			calls: callsAmong(text),
		}).toEqual({ words, cut, calls });
	});

	it("gives each word's span in the text", () => {
		const text = ' a "b c"  d(e) ';
		expect(topLevelCSSWordSpans(text)).toEqual([
			[1, 2],
			[3, 8],
			[10, 14],
		]);
	});
});

describe("a value split at a separator", () => {
	test("gives each part's span, the separators left out", () => {
		const text = "a, f(b, c) ,d";
		const spans = splitTopLevelSpans(text, ",", VALUE_TEXT);
		expect(spans).toEqual([
			[0, 1],
			[2, 11],
			[12, 13],
		]);
		expect(spans.map((span) => spanned(text, trimSpan(text, span)))).toEqual(["a", "f(b, c)", "d"]);
	});

	test("trims a span of CSS whitespace only, and to nothing when that is all it holds", () => {
		expect(trimSpan(" \ta\u00a0 ", [0, 5])).toEqual([2, 4]);
		expect(trimSpan("a  b", [1, 3])).toEqual([3, 3]);
	});

	test("reads a comma list's items trimmed, an empty one left out, `//` as the mode reads it", () => {
		expect(commaList(" base, utilities ,, components ")).toEqual([
			"base",
			"utilities",
			"components",
		]);
		expect(commaList("a(1, 2), b")).toEqual(["a(1, 2)", "b"]);
		// Mid-value `//` is text to a stylesheet, and a comment to a directive,
		// which no comma inside it splits.
		expect(commaList("a, // b, c\n d", STYLESHEET)).toEqual(["a", "// b", "c\n d"]);
		expect(commaList("a, // b, c\n d", DIRECTIVE_TEXT)).toEqual(["a", "// b, c\n d"]);
	});
});

describe("a directive body's top-level blocks", () => {
	test("blankBlocks blanks each top-level block's interior, and no brace inside a string", () => {
		expect(blankBlocks('a { b } "{" c { d { e } }', DIRECTIVE_TEXT)).toBe(
			'a {   } "{" c {         }',
		);
	});

	test("copies a block that never closes as it is", () => {
		expect(blankBlocks("a { b } c { d", DIRECTIVE_TEXT)).toBe("a {   } c { d");
	});
});
