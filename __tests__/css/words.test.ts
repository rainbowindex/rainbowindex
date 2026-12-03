/**
 * A value's top-level words (src/css/top-level.ts) and its calls (src/css/calls.ts), as one table per
 * question, each reader's answer a column.
 *
 * The directives and the shadow grammar split a value into words and recognise
 * a call through these two readers, so none of them cuts inside a `var()`,
 * takes a string apart, or reads `SELECTOR(…)` and `light-dark (…)` apart from
 * the others. The edges are pinned here: a string, an escape, a comment, a
 * nested or unclosed call, a name's case, a space before the `(`, a separator.
 */

import { describe, expect, it } from "vitest";
import { classTokens } from "../../src/chars.js";
import { callAt, wholeCall } from "../../src/css/calls.js";
import { topLevelCSSWords, topLevelCSSWordSpans } from "../../src/css/top-level.js";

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

describe("a call at an offset", () => {
	// text, offset, the call's name and argument — null when no call stands there
	const CALLS: ReadonlyArray<readonly [string, number, readonly [string, string] | null]> = [
		["rgb(0 0 0)", 0, ["rgb", "0 0 0"]],
		// A function's name is ASCII case-insensitive; a dashed one is not.
		["RGB(0 0 0)", 0, ["rgb", "0 0 0"]],
		["Light-Dark(a, b)", 0, ["light-dark", "a, b"]],
		["--Theme(--x)", 0, ["--Theme", "--x"]],
		// The Kelvin sign lowers to `k` by Unicode, and is no ASCII capital.
		["\u212Aalc(1)", 0, ["\u212Aalc", "1"]],
		["é(1)", 0, ["é", "1"]],
		// The `(` follows the name straight away.
		["rgb (0)", 0, null],
		["rgb\n(0)", 0, null],
		// A name is an identifier.
		["-x(1)", 0, ["-x", "1"]],
		["2x(1)", 0, null],
		["-2(1)", 0, null],
		["(1)", 0, null],
		["a\\(b(1)", 0, ["a\\(b", "1"]],
		["x var(1)", 2, ["var", "1"]],
		// The `)` that closes it is the first outside every string, comment,
		// escape and group of parentheses its argument opens.
		['f(")")', 0, ["f", '")"']],
		["f(/* ) */ a)", 0, ["f", "/* ) */ a"]],
		["f(\\))", 0, ["f", "\\)"]],
		["f(g(h()))", 0, ["f", "g(h())"]],
		// The walk counts each kind of bracket apart (css/lexer.ts), so a `)`
		// closes the call whatever `[` or `{` it stands in, and a stray closer is
		// nothing.
		["f([)])", 0, ["f", "["]],
		["f({)})", 0, ["f", "{"]],
		["f(])", 0, ["f", "]"]],
		// No `//` is a comment inside a call.
		["url(//cdn.example/a.png)", 0, ["url", "//cdn.example/a.png"]],
		// One that never closes is no call.
		["rgb(0 0 0", 0, null],
		["f((a)", 0, null],
	];

	it.each(CALLS)("%j at %i", (text, at, expected) => {
		const call = callAt(text, at);
		expect(call === null ? null : [call.name, text.slice(call.argStart, call.close)]).toEqual(
			expected,
		);
		if (call !== null) expect(text[call.end - 1]).toBe(")");
	});
});

describe("a value that is one call", () => {
	// text, the call's name and argument trimmed — null when the value is not exactly one call
	const WHOLE: ReadonlyArray<readonly [string, readonly [string, string] | null]> = [
		["light-dark(red, blue)", ["light-dark", "red, blue"]],
		["LIGHT-DARK( red , blue )", ["light-dark", "red , blue"]],
		['selector(".dark")', ["selector", '".dark"']],
		["superellipse(2)", ["superellipse", "2"]],
		// Not the value: text after the `)`, or before the name.
		["light-dark(red, blue) x", null],
		[" light-dark(red, blue)", null],
		// The `)` that closes the call, not the last one in the value.
		["selector(.a) .b)", null],
		["var(--x, a) b)", null],
		["light-dark (red, blue)", null],
		["light-dark(red, blue", null],
	];

	it.each(WHOLE)("%j", (text, expected) => {
		const call = wholeCall(text);
		expect(call === null ? null : [call.name, call.inner]).toEqual(expected);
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
		expect(classTokens(text)).toEqual(classes);
	});
});
