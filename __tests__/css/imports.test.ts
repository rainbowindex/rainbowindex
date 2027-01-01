/**
 * The `@import` prelude readers (src/css/imports.ts): the target an `@import`
 * or `@reference` names, quoted or as a `url()`, and what follows it. Then a
 * stylesheet's lead: what has to stay above rules a tool writes into it.
 */

import { describe, expect, it } from "vitest";
import {
	importsEnd,
	readImportPrelude,
	readImportTarget,
	readImportTargets,
	readLead,
	readURL,
} from "../../src/css/imports.js";

describe("the @import prelude readers", () => {
	it("read a quoted target and what follows it", () => {
		expect(readImportPrelude(' "a.css" screen and (min-width: 40rem)')).toEqual({
			target: "a.css",
			condition: "screen and (min-width: 40rem)",
		});
		expect(readImportPrelude("'a.css'")).toEqual({ target: "a.css", condition: "" });
		expect(readImportPrelude('"a\\"b.css"')).toEqual({ target: 'a"b.css', condition: "" });
	});

	it("read a url() target, quoted or bare, in any case", () => {
		expect(readImportPrelude("url(a.css) layer(base)")).toEqual({
			target: "a.css",
			condition: "layer(base)",
		});
		expect(readImportPrelude('URL( "a.css" )')).toEqual({ target: "a.css", condition: "" });
		expect(readURL("url(a.css)", 0)).toEqual({ target: "a.css", nextIndex: 10 });
		expect(readURL("a.css", 0)).toEqual({ target: null, nextIndex: 0 });
	});

	it("read a url() as CSS reads one: a name with its `(` straight after it", () => {
		expect(readImportPrelude('url ("a.css") screen')).toBeNull();
		expect(readURL("urlx", 0)).toEqual({ target: null, nextIndex: 0 });
		expect(readURL("url   x", 0)).toEqual({ target: null, nextIndex: 0 });
		expect(readURL("xurl(a.css)", 1)).toEqual({ target: "a.css", nextIndex: 11 });
	});

	it("read a bare url() as CSS does: to its first unescaped `)`, with nothing else in it special", () => {
		expect(readImportPrelude(String.raw`url(a\)b.css) screen`)).toEqual({
			target: "a)b.css",
			condition: "screen",
		});
		expect(readImportPrelude("url(a/*b.css) screen")).toEqual({
			target: "a/*b.css",
			condition: "screen",
		});
		expect(readImportPrelude("url(//cdn.example/a.css)")).toEqual({
			target: "//cdn.example/a.css",
			condition: "",
		});
	});

	it("read a url() the text ends in as closed there, as CSS does", () => {
		expect(readURL("url(foo", 0)).toEqual({ target: "foo", nextIndex: 7 });
		expect(readURL('url("foo"', 0)).toEqual({ target: "foo", nextIndex: 9 });
	});

	it("read a target whose line break a backslash carries over, CRLF included", () => {
		expect(readImportPrelude('"a\\\r\nb.css" screen')).toEqual({
			target: "ab.css",
			condition: "screen",
		});
	});

	it("read nothing from a prelude with no target", () => {
		expect(readImportPrelude("")).toBeNull();
		expect(readImportPrelude("   ")).toBeNull();
		expect(readImportPrelude('"unterminated')).toBeNull();
		expect(readImportTarget("screen", 0)).toEqual({ target: null, nextIndex: 0 });
	});

	it("land just past the target, so a caller can tell a bare import from a conditional one", () => {
		const bare = ' "a.css";';
		expect(readImportTarget(bare, 0).nextIndex).toBe(bare.indexOf(";"));
		const conditional = ' "a.css" screen;';
		expect(conditional.slice(readImportTarget(conditional, 0).nextIndex).trim()).toBe("screen;");
	});

	it("read every @import target in a stylesheet, outside comments and strings", () => {
		const css = [
			'@import "a.css";',
			'/* @import "b.css"; */',
			"@import url(c.css) screen;",
			'.x { content: "@import \\"d.css\\""; }',
			"@media (x) { @import 'e.css'; }",
		].join("\n");
		expect(readImportTargets(css)).toEqual(["a.css", "c.css", "e.css"]);
	});
});

/**
 * readURL steps over each escape whole (escapeEnd), so an escaped `)` never
 * ends the url, and a hex escape's own space stays part of it.
 */
describe("a url() with hex escapes in it", () => {
	it.each([
		[String.raw`url(a\29 b)`, "a)b", 11],
		[String.raw`url(\31 23)`, "123", 11],
	] as const)("%j names %j", (text, target, nextIndex) => {
		expect(readURL(text, 0)).toEqual({ target, nextIndex });
	});
});

describe("importsEnd", () => {
	it.each([
		[[], 0],
		[["charset", "layer"], 2],
		[["charset", "layer", "import", "import"], 4],
		// CSS drops an `@import` below either of these.
		[["import", "namespace"], 1],
		[["import", "layer", "import"], 1],
		[["namespace"], 0],
	])("places an @import added to %j after %i of them", (names, end) => {
		expect(importsEnd(names)).toBe(end);
	});
});

describe("readLead", () => {
	it("takes a stylesheet apart where an @import is last read", () => {
		expect(
			readLead(
				'@charset "utf-8";\n@layer a, b;\n/* fonts */\n@import url(https://x.example/a.css);\n@namespace svg url(http://s.example);\n.x { color: red; }\n',
			),
		).toEqual({
			imports:
				'@charset "utf-8";\n@layer a, b;\n/* fonts */\n@import url(https://x.example/a.css);',
			statements: "@namespace svg url(http://s.example);",
			rest: ".x { color: red; }",
		});
	});

	it("moves an @import below a rule up into the lead", () => {
		// What inlining `@import "./a.css"; @import url(…);` leaves.
		expect(readLead(".a { color: red; }\n@import url(b.css) screen;\n.b { color: blue; }")).toEqual(
			{
				imports: "@import url(b.css) screen;",
				statements: "",
				rest: ".a { color: red; }\n.b { color: blue; }",
			},
		);
	});

	it("leaves a stylesheet with no lead as it was written", () => {
		const css = "\n\n.a { color: red; }\n";
		expect(readLead(css)).toEqual({ imports: "", statements: "", rest: css });
	});

	it("reads no @import in a comment, a string or a block", () => {
		const css =
			'.a { content: "@import x;"; }\n/* @import "b.css"; */\n@media print { @import "c.css"; }';
		expect(readLead(css)).toEqual({ imports: "", statements: "", rest: css });
	});

	it("ends the lead at a @layer block, which is a rule", () => {
		const css = "@layer base { a { color: red; } }";
		expect(readLead(css)).toEqual({ imports: "", statements: "", rest: css });
	});

	it("ends a statement the text ends in, and leaves one that never closes", () => {
		expect(readLead('@import "a.css"').imports).toBe('@import "a.css";');
		// Above other text, an open `url(` would take that text in with it.
		const open = "@import url(a.css";
		expect(readLead(open)).toEqual({ imports: "", statements: "", rest: open });
	});
});
