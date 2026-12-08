/**
 * The comments in CSS as written (src/css/comments.ts): where they are, whose
 * they are, and the text with them removed or blanked. Every remover and
 * blanker is a case of one rewriter, `replaceTrivia`, so a comment ends where
 * the walk says it does for all of them; the removers' answers are one table,
 * each a column, the package stylesheet's stripper (project/strip-comments.ts)
 * among them. How `//` reads in each mode is css/lexer.test.ts'.
 */

import { describe, expect, it, test } from "vitest";
import {
	blankComments,
	blankSpan,
	commentsAbove,
	commentsIn,
	firstCode,
	readDirectiveText,
	replaceTrivia,
	stripDirectiveComments,
	withoutComments,
} from "../../src/css/comments.js";
import { STYLESHEET, VALUE_TEXT } from "../../src/css/lexer.js";
import { stripCSSComments } from "../../src/project/strip-comments.js";

describe("comments", () => {
	test("commentsIn lists each comment as written, with where it starts", () => {
		expect(commentsIn('a /* one */ "/* not */" b /* two */', STYLESHEET)).toEqual([
			{ text: "/* one */", start: 2 },
			{ text: "/* two */", start: 26 },
		]);
	});

	test("withoutComments leaves a space in each one's place", () => {
		expect(withoutComments("a/* x */b", STYLESHEET)).toBe("a b");
	});

	test("firstCode skips whitespace and comments", () => {
		expect(firstCode("  /* x */\n  .a {}")).toBe(12);
		expect(firstCode(" /* only */ ")).toBe(-1);
	});

	test("a no-break space is code, not whitespace, as CSS reads it", () => {
		// CSS reads U+00A0 as part of the token beside it, so it is the first
		// code of the text, and a comment behind one sits on a line with code.
		expect(firstCode("\u00a0/* x */ .a {}")).toBe(0);
		expect(firstCode(" \t/* x */ .a {}")).toBe(10);
		const css = "\u00a0/* a */\n@x;";
		const start = css.indexOf("@x");
		expect(commentsAbove(css, 0, start)).toBe(start);
		expect(commentsAbove(" /* a */\n@x;", 0, 9)).toBe(1);
	});
});

describe("commentsAbove", () => {
	/** The text commentsAbove assigns to the statement starting at `marker`. */
	function above(css: string, marker: string, from = 0): string {
		const start = css.indexOf(marker);
		return css.slice(commentsAbove(css, from, start), start);
	}

	test("takes the run of comments directly above", () => {
		expect(above("/* a */\n/* b */\n@x;", "@x")).toBe("/* a */\n/* b */\n");
	});

	test("a blank line ends the run", () => {
		expect(above("/* heading */\n\n/* a */\n@x;", "@x")).toBe("/* a */\n");
		expect(above("/* heading */\n\n@x;", "@x")).toBe("");
	});

	test("a comment on the line code ended on is that code's", () => {
		const css = ".a {} /* note */\n@x;";
		expect(above(css, "@x", css.indexOf("}") + 1)).toBe("");
		expect(above("@y; /* note */\n/* a */\n@x;", "@x", 3)).toBe("/* a */\n");
	});

	test("code after a comment takes it", () => {
		expect(above("/* a */ .b {}\n@x;", "@x")).toBe("");
	});

	test("a comment-shaped string is not a comment", () => {
		expect(above('.a { content: "/* no */"; }\n@x;', "@x")).toBe("");
	});
});

describe("replaceTrivia, the one rewriter", () => {
	it("replaces comments, strings, or both, and keeps what a replacer declines", () => {
		const css = `a /* c */ "s/*" b /*! keep */ 'q'`;
		expect(replaceTrivia(css, VALUE_TEXT, { comment: () => "" })).toBe(`a  "s/*" b  'q'`);
		const spaces = blankSpan(css);
		expect(replaceTrivia(css, VALUE_TEXT, { comment: spaces, string: spaces })).toHaveLength(
			css.length,
		);
		expect(
			replaceTrivia(css, VALUE_TEXT, {
				comment: (start) => (css.startsWith("/*!", start) ? undefined : ""),
			}),
		).toBe(`a  "s/*" b /*! keep */ 'q'`);
		expect(replaceTrivia("a b", VALUE_TEXT, { comment: () => "" })).toBe("a b");
	});

	it("blanks a span to spaces, keeping every line break of each kind when asked", () => {
		const css = 'a /* x\r\ny\rz\u2028w */ "s\\\nt" b';
		const blanked = (keepLineBreaks: boolean) => {
			const spaces = blankSpan(css, { keepLineBreaks });
			return replaceTrivia(css, VALUE_TEXT, { comment: spaces, string: spaces });
		};
		expect(blanked(false)).toBe(`a ${" ".repeat(css.length - 4)} b`);
		// A carriage return alone is a line break too: the editor's blank once kept only `\n`.
		expect(blanked(true)).toBe(`a ${"    \r\n \r \u2028    "} ${"   \n  "} b`);
	});
});

describe("a comment, taken out by each remover", () => {
	// text; withoutComments as a stylesheet, stripDirectiveComments,
	// blankComments as a stylesheet, and stripCSSComments (a package's stylesheet)
	const REMOVED: ReadonlyArray<
		readonly [
			text: string,
			stylesheet: string,
			directive: string,
			blanked: string,
			packaged: string,
		]
	> = [
		// A block comment between two tokens keeps them apart.
		["a/* x */b", "a b", "a b", "a       b", "a b"],
		// Beside whitespace, the package stripper leaves nothing of it.
		["a /* x */ b", "a   b", "a   b", "a         b", "a  b"],
		// A notice survives a package's stripping, and no other remover.
		[
			"a{b:1px/*c*/solid}/*! MIT */",
			"a{b:1px solid} ",
			"a{b:1px solid} ",
			"a{b:1px     solid}          ",
			"a{b:1px solid}/*! MIT */",
		],
		["/*! only */a{}", " a{}", " a{}", "           a{}", "/*! only */a{}"],
		// A comment-shaped string is text; `//` after code is a comment to a directive alone.
		['"/* s */" // x', '"/* s */" // x', '"/* s */" ', '"/* s */" // x', '"/* s */" // x'],
	];

	it.each(REMOVED)(
		"%j: the removers' answers",
		(text, stylesheet, directive, blanked, packaged) => {
			expect({
				stylesheet: withoutComments(text, STYLESHEET),
				directive: stripDirectiveComments(text),
				blanked: blankComments(text, STYLESHEET),
				packaged: stripCSSComments(text),
			}).toEqual({ stylesheet, directive, blanked, packaged });
		},
	);

	it("blanks without moving an offset", () => {
		for (const [text] of REMOVED)
			expect(blankComments(text, STYLESHEET), text).toHaveLength(text.length);
	});
});

describe("readDirectiveText", () => {
	it("reads a directive's text without its comments, and places each offset where it was written", () => {
		const { text, place } = readDirectiveText("a /* c */ b", 10);
		expect(text).toBe("a   b");
		expect([place(0), place(1), place(text.indexOf("b"))]).toEqual([10, 11, 20]);
	});

	it("takes `//` for a comment, as directive text reads it", () => {
		const written = "a // c\nb";
		const { text, place } = readDirectiveText(written, 0);
		expect(text).toBe("a \nb");
		expect(place(text.indexOf("b"))).toBe(written.indexOf("b"));
	});

	it("hands text with no comment back as it is, its offsets moved by the base alone", () => {
		const { text, place } = readDirectiveText("a b", 4);
		expect(text).toBe("a b");
		expect(place(2)).toBe(6);
	});
});
