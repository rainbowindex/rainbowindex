/**
 * The walk every CSS reader shares (src/css/lexer.ts): the directive parser,
 * the Vite pre-pass, the stylesheet stripper, the activation scans and the
 * Tailwind migrator all read through it.
 *
 * What these pin is the reading they all rely on, so they cannot disagree
 * about strings, comments and `//`: offsets into the text as written, nothing
 * inside a comment or a string — or behind a backslash — taken for structure,
 * and `//` read the way the caller says it is.
 */

import { describe, expect, test } from "vitest";
import { commentsIn, stripDirectiveComments, withoutComments } from "../../src/css/comments.js";
import {
	closingBrace,
	closingParen,
	DIRECTIVE_TEXT,
	eachTrivia,
	firstStop,
	type LexOptions,
	preludeEnd,
	STYLESHEET,
	VALUE_TEXT,
	walk,
} from "../../src/css/lexer.js";

describe("the walk", () => {
	/** The characters a walk hands its visitor, as a string. */
	const visited = (css: string, options: LexOptions = STYLESHEET) => {
		let out = "";
		walk(
			css,
			0,
			(code) => {
				out += String.fromCharCode(code);
			},
			options,
		);
		return out;
	};

	test("a backslash escapes the character after it: it opens, closes and ends nothing", () => {
		expect(visited("a\\{b")).toBe("a\\b");
		expect(preludeEnd("@x a\\;b;", 2, STYLESHEET)).toBe(7);
		// The brace and the comma behind a backslash: css/nesting.test.ts' tables.
	});

	test("a string ends at its closing quote, or at its line, and an escaped quote does not end it", () => {
		expect(visited('a"b\\"c"d')).toBe("ad");
		expect(visited('a"open\nb')).toBe("a\nb");
	});

	test("a string ends at any CSS line break, and a backslash carries it over one, CRLF included", () => {
		const strings = (css: string) => {
			const found: Array<[end: number, closed: boolean]> = [];
			eachTrivia(css, STYLESHEET, {
				string: (_start, end, closed) => found.push([end, closed]),
			});
			return found;
		};
		expect(strings('"a\\\r\nb"')).toEqual([[7, true]]);
		expect(strings('"a\\\nb"')).toEqual([[6, true]]);
		expect(strings('"a\rb')).toEqual([[2, false]]);
		expect(strings('"a\fb')).toEqual([[2, false]]);
		expect(strings('"a\r\nb')).toEqual([[2, false]]);
	});

	test("a line comment ends before any CSS line break", () => {
		expect(commentsIn("// a\r\nb", DIRECTIVE_TEXT)).toEqual([{ text: "// a", start: 0 }]);
		expect(commentsIn("// a\fb", DIRECTIVE_TEXT)).toEqual([{ text: "// a", start: 0 }]);
	});

	test("`//` opens a comment where the caller says it does", () => {
		const css = "a: https://x;\n// note\nb: 1 // tail\nc: url(//cdn)";
		expect(stripDirectiveComments(css)).toBe("a: https:\n\nb: 1 \nc: url(//cdn)");
		expect(withoutComments(css, STYLESHEET)).toBe("a: https://x;\n\nb: 1 // tail\nc: url(//cdn)");
		expect(withoutComments(css, VALUE_TEXT)).toBe(css);
	});
});

describe("the named walks", () => {
	test("firstStop finds the first of its characters as code, and asks `accept` about depth", () => {
		expect(firstStop('"{" /* { */ \\{ {', 0, "{", STYLESHEET)).toBe(15);
		expect(firstStop("a{b{", 2, "{", STYLESHEET)).toBe(3);
		expect(firstStop("abc", 0, "{", STYLESHEET)).toBe(-1);
		expect(firstStop("(a,b),c", 0, ",", VALUE_TEXT, (parens) => parens === 0)).toBe(5);
	});

	test("eachTrivia hands over each comment and string, and how `//` reads is the caller's", () => {
		const seen = (text: string, lex: LexOptions) => {
			const found: string[] = [];
			eachTrivia(text, lex, {
				comment: (start, end) => found.push(text.slice(start, end)),
				string: (start, end) => found.push(text.slice(start, end)),
			});
			return found;
		};
		expect(seen('a /* b */ "c"', VALUE_TEXT)).toEqual(["/* b */", '"c"']);
		expect(seen("// a", VALUE_TEXT)).toEqual([]);
		expect(seen("// a", STYLESHEET)).toEqual(["// a"]);
	});

	test("closingParen finds the `)` that closes the `(` it starts on", () => {
		expect(closingParen('(a (b) ")" /* ) */ \\) )', 0, VALUE_TEXT)).toBe(22);
		expect(closingParen("(a (b)", 0, VALUE_TEXT)).toBe(-1);
	});
});

describe("blocks", () => {
	test("closingBrace reads `//` the caller's way", () => {
		// What else hides a `}` — a string, a comment, an escape — is
		// css/nesting.test.ts' table. Standard CSS has no line comments, so there the note's `}` closes the block.
		const body = "{\n // soft }\n card: 1px;\n}";
		expect(closingBrace(body, 0, VALUE_TEXT)).toBe(body.indexOf("}"));
		expect(closingBrace(body, 0, DIRECTIVE_TEXT)).toBe(body.length - 1);
		expect(closingBrace("{ a: b // c }\n}", 0, STYLESHEET)).toBe(12);
	});

	test("preludeEnd stops at a `{`, `;` or `}` outside strings and parentheses", () => {
		expect(preludeEnd('@source "a{b;c";', 7, STYLESHEET)).toBe(15);
		expect(preludeEnd("@custom x (&:is(a;b)) { }", 7, STYLESHEET)).toBe(22);
		expect(preludeEnd("@color }", 6, STYLESHEET)).toBe(7);
		expect(preludeEnd("@color dark", 6, STYLESHEET)).toBe(-1);
	});
});

/**
 * The walk steps over each escape whole (escapeEnd), so an escaped brace or
 * semicolon, spelled as itself or in hex, is no stop.
 */
describe("the walk over hex escapes", () => {
	test("an escaped brace is no brace, spelled either way", () => {
		expect(firstStop(String.raw`\7b {`, 0, "{", STYLESHEET)).toBe(4);
		expect(firstStop(String.raw`\{ {`, 0, "{", STYLESHEET)).toBe(3);
		expect(firstStop(String.raw`a\31 23;b`, 0, ";", STYLESHEET)).toBe(7);
	});
});
