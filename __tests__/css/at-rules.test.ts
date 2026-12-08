/**
 * The at-rules in CSS as written (src/css/at-rules.ts): where one may begin,
 * its name, its prelude and its body, and the one comparison of a CSS
 * at-rule's name. An `@`, `{` or `;` inside a string or a comment is text, and
 * an offset is into the text as written.
 */

import { describe, expect, test } from "vitest";
import { atRulePrelude, atRules, isCSSAtRuleNamed, scanAtRules } from "../../src/css/at-rules.js";
import { STYLESHEET } from "../../src/css/lexer.js";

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

	test("an `@` opens an at-rule only where one may begin: not inside an escaped selector or a word", () => {
		expect(names(String.raw`.\@color\:red { } a@b 1; @keep 1;`)).toEqual(["keep 1"]);
		// Straight after a comment, or a no-break space pasted in front of it, it does.
		expect(names("/* x */@keep 1;")).toEqual(["keep 1"]);
		expect(names("\u00a0@keep 1;")).toEqual(["keep 1"]);
	});

	test("an at-rule nothing ends reads no further", () => {
		expect(names("@keep 1; @open")).toEqual(["keep 1"]);
		expect(names("@keep 1; @block {")).toEqual(["keep 1"]);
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

	test("names a CSS at-rule ASCII case-insensitively, and nothing past ASCII folds", () => {
		expect(isCSSAtRuleNamed("IMPORT", "import")).toBe(true);
		expect(isCSSAtRuleNamed("Media", "media")).toBe(true);
		expect(isCSSAtRuleNamed("layer", "media")).toBe(false);
		// The Kelvin sign lowers to `k` by Unicode, and is no ASCII capital.
		expect(isCSSAtRuleNamed("\u212Aeyframes", "keyframes")).toBe(false);
	});
});

describe("atRulePrelude", () => {
	test("is the prelude without its comments, trimmed, and where it stops", () => {
		const css = "@media /* c */ screen { }";
		expect(atRulePrelude(css, "@media".length)).toEqual({
			prelude: "screen",
			stop: css.indexOf("{"),
		});
	});

	test("runs to the end of the text when nothing ends it", () => {
		expect(atRulePrelude("@media screen", "@media".length)).toEqual({
			prelude: "screen",
			stop: -1,
		});
	});
});

describe("atRules", () => {
	/** The names `atRules` hands over in `css`, `resume` deciding where each goes on. */
	const handed = (css: string, resume: (name: string) => boolean | number | undefined) => {
		const seen: string[] = [];
		const stopped = atRules(
			css,
			(name) => {
				seen.push(name);
				return resume(name);
			},
			STYLESHEET,
		);
		return { seen, stopped };
	};

	test("reads a block's body for more at-rules unless told where to resume", () => {
		const css = "@a { @b 1; } @c 1;";
		expect(handed(css, () => undefined)).toEqual({ seen: ["a", "b", "c"], stopped: false });
		expect(handed(css, (name) => (name === "a" ? css.indexOf("}") + 1 : undefined))).toEqual({
			seen: ["a", "c"],
			stopped: false,
		});
	});

	test("stops at the at-rule it is told to, and answers that it did", () => {
		expect(handed("@a 1; @b 1; @c 1;", (name) => name === "b")).toEqual({
			seen: ["a", "b"],
			stopped: true,
		});
	});
});
