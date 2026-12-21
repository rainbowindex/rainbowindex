/**
 * The editor's CSS text readers (editor/css-text.ts): a stylesheet's comments
 * and strings, the text with them blanked, and where a block closes — each the
 * lexer's own reading under the stylesheet rule, at the edges where a lexer of
 * one's own goes wrong: a quote that never closes, `//`, an escape.
 */

import { describe, expect, test } from "vitest";
import { blankTrivia, closingBrace, cssTrivia } from "../../src/editor/css-text.js";
import { spanned } from "../helpers/kit/spans.js";

/** Each comment and string in `css`, as `kind:text` with `?` for one that did not close. */
const trivia = (css: string) =>
	cssTrivia(css).map((run) => `${run.kind}:${spanned(css, run)}${run.closed ? "" : "?"}`);

describe("cssTrivia", () => {
	test.each([
		["a block comment", "a /* x */ b", ["comment:/* x */"]],
		["a string, either quote", `a "x" 'y'`, ['string:"x"', "string:'y'"]],
		["a quote inside a comment opens nothing", "/* it's */ a", ["comment:/* it's */"]],
		["a comment inside a string is text", '"/* x */" a', ['string:"/* x */"']],
		["an escaped quote ends nothing", '"a\\"b" c', ['string:"a\\"b"']],
		["an escaped quote outside a string opens nothing", ".a\\'b { }", []],
		["a string that never closes ends at its line", '"abc\nd { }', ['string:"abc?']],
		["a comment the text ends inside", "a /* b", ["comment:/* b?"]],
		["`//` where a statement starts", ".a {\n// x\n}", ["comment:// x"]],
		["`//` the text ends on", "// x", ["comment:// x?"]],
		["`//` a CRLF ends", "// x\r\n.a { }", ["comment:// x"]],
		["`//` a form feed ends", "// x\f.a { }", ["comment:// x"]],
		["a string a carriage return ends", '"abc\rd', ['string:"abc?']],
		["`//` inside a value is no comment", ".a { b: url(//cdn/x.png); }", []],
		["`//` after a value is no comment", ".a { b: c // d\n}", []],
		["a comment whose star is its first", "/*/ a", ["comment:/*/ a?"]],
	] as const)("%s", (_name, css, expected) => {
		expect(trivia(css)).toEqual(expected);
	});
});

describe("blankTrivia", () => {
	test("blanks every comment and string, offsets where they were", () => {
		const css = '.a { content: "}"; } /* @apply p-4; */ .b {}';
		const blanked = blankTrivia(css);
		expect(blanked).toHaveLength(css.length);
		expect(blanked).toBe(`.a { content:    ; } ${" ".repeat("/* @apply p-4; */".length)} .b {}`);
	});

	test("keeps the line breaks inside one when asked, and blanks them otherwise", () => {
		const css = "a /* x\ny */ b";
		expect(blankTrivia(css)).toBe(`a ${" ".repeat(9)} b`);
		expect(blankTrivia(css, { keepLineBreaks: true })).toBe("a     \n     b");
	});

	test.each([
		["a carriage return", "\r"],
		["a CRLF", "\r\n"],
		["a line separator", "\u2028"],
	] as const)("keeps %s inside one as the line break it is", (_name, lineBreak) => {
		// It once kept a line feed alone, so a file whose lines end in a carriage
		// return lost every line a comment held.
		const css = `a /* x${lineBreak}y */ b`;
		const kept = blankTrivia(css, { keepLineBreaks: true });
		expect(kept).toHaveLength(css.length);
		expect(kept).toBe(`a     ${lineBreak}     b`);
	});

	test("reads `//` as the stylesheet does", () => {
		expect(blankTrivia(".a {\n// @apply x;\n}")).toBe(`.a {\n${" ".repeat(12)}\n}`);
		expect(blankTrivia(".a { b: url(//x); }")).toBe(".a { b: url(//x); }");
	});
});

describe("closingBrace", () => {
	test.each([
		["a block", ".a { b: c; }", 3, 11],
		["nested blocks", ".a { .b { } }", 3, 12],
		["a brace in a string closes nothing", '.a { content: "}"; }', 3, 19],
		["a brace in a comment closes nothing", ".a { /* } */ }", 3, 13],
		["an escaped brace closes nothing", ".a { .b\\} {} }", 3, 13],
		["a block that never closes", ".a { b: c;", 3, -1],
	] as const)("%s", (_name, css, open, close) => {
		expect(css[open]).toBe("{");
		expect(closingBrace(css, open)).toBe(close);
	});
});
