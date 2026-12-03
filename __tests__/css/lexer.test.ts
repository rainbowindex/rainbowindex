/**
 * The CSS reader every layer shares: the directive parser, the Vite pre-pass,
 * the stylesheet stripper, the activation scans and the Tailwind migrator.
 *
 * What these pin is the reading they all rely on, so they cannot disagree
 * about strings, comments and `//`: offsets into the text as written, nothing
 * inside a comment or a string — or behind a backslash — taken for structure,
 * and `//` read the way the caller says it is.
 */

import { describe, expect, test } from "vitest";
import { scanAtRules } from "../../src/css/at-rules.js";
import {
	commentsAbove,
	commentsIn,
	firstCode,
	stripDirectiveComments,
	withoutComments,
} from "../../src/css/comments.js";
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
import { blankBlocks } from "../../src/css/top-level.js";

/** name → prelude, the part of each at-rule most tests care about. */
const names = (css: string) =>
	scanAtRules(css).map((rule) => `${rule.name} ${rule.prelude}`.trim());

describe("scanAtRules", () => {
	test("reads statements and blocks, with offsets into the input", () => {
		const css = '@import "a.css";\n@media (width > 1px) { .a { color: red; } }';
		const [statement, block] = scanAtRules(css);
		expect(statement).toEqual({
			name: "import",
			prelude: '"a.css"',
			body: null,
			start: 0,
			end: 16,
		});
		expect(block.name).toBe("media");
		expect(block.body).toBe(" .a { color: red; } ");
		expect(css.slice(block.start, block.end)).toBe("@media (width > 1px) { .a { color: red; } }");
	});

	test("skips an at-rule's body, and reads a plain rule's", () => {
		expect(
			names(
				"@media print { @keyframes x { to { opacity: 0; } } }\n.a { @variant dark { color: red; } }",
			),
		).toEqual(["media print", "variant dark"]);
	});

	test("an `@`, `{` or `;` in a string is text", () => {
		expect(
			names('.a { content: "@x {"; } @b 1; .c { background: url("a@2x.png"); } @d { }'),
		).toEqual(["b 1", "d"]);
		expect(names('@import "a;b.css" layer(x);')).toEqual(['import "a;b.css" layer(x)']);
	});

	test("an `@`, `{` or `;` in a comment is text, and the prelude drops the comment", () => {
		expect(names("/* @nope { */ @keep /* ; */ 1;")).toEqual(["keep 1"]);
	});

	test("`//` is a comment where a statement starts, and content anywhere else", () => {
		expect(names("// @nope 1;\n@keep 1;")).toEqual(["keep 1"]);
		expect(names("@import url(//cdn.example/a.css);")).toEqual(["import url(//cdn.example/a.css)"]);
	});

	test("a string ends at its line, as CSS reads it", () => {
		expect(names('.a { content: "open\n}\n@b 1;')).toEqual(["b 1"]);
	});

	test("an at-rule a block closes before it ends is a statement that stops at the `}`", () => {
		// A semicolon-less `@apply` at the end of a rule. Read to the next `{`, it
		// ran on into the next rule and took that rule's body for its own.
		const css = ".a { @apply p-4 }\n.b { color: red; }";
		const [apply] = scanAtRules(css);
		expect(apply).toMatchObject({ name: "apply", prelude: "p-4", body: null });
		expect(css.slice(apply.start, apply.end)).toBe("@apply p-4 ");
	});

	test("an `@` before a digit opens no at-rule — an identifier never starts with one", () => {
		// The unquoted retina URL. Read as `@2x`, the scan ran on to the next `{`
		// and swallowed everything between, keyframes included.
		expect(names(".a { background: url(a@2x.png); }\n@keep 1;")).toEqual(["keep 1"]);
		expect(names("@keyframes x { from { background: url(a@2x.png) } }")).toEqual(["keyframes x"]);
		// A digit inside a name is still a name character.
		expect(names("@media3 1;")).toEqual(["media3 1"]);
	});
});

describe("an at-rule's name", () => {
	const read = (css: string) => scanAtRules(css).map((rule) => [rule.name, rule.prelude]);

	test("is read whole, as CSS reads one at-keyword", () => {
		expect(read("@color日本 { x: y }")).toEqual([["color日本", ""]]);
		expect(read("@ふわっ x;")).toEqual([["ふわっ", "x"]]);
		expect(read(String.raw`@c\6flor { x: y }`)).toEqual([[String.raw`c\6flor`, ""]]);
		expect(read(String.raw`@\66oo 1;`)).toEqual([[String.raw`\66oo`, "1"]]);
		expect(read("@--x 1;")).toEqual([["--x", "1"]]);
		expect(read("@-x 1;")).toEqual([["-x", "1"]]);
	});

	test("starts as an identifier starts, so `@-2x` holds no at-rule", () => {
		expect(read("@-2x 1;")).toEqual([]);
		expect(read("@2x 1;")).toEqual([]);
	});
});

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
		expect(firstCode(" /* x */ .a {}")).toBe(0);
		expect(firstCode(" \t/* x */ .a {}")).toBe(10);
		const css = " /* a */\n@x;";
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

	test("blankBlocks blanks each top-level block's interior, and no brace inside a string", () => {
		expect(blankBlocks('a { b } "{" c { d { e } }', DIRECTIVE_TEXT)).toBe(
			'a {   } "{" c {         }',
		);
	});
});
