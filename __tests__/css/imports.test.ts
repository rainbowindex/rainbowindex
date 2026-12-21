/**
 * The `@import` prelude readers (src/css/imports.ts): the target an `@import`
 * or `@reference` names, quoted or as a `url()`, and what follows it.
 */

import { describe, expect, it } from "vitest";
import {
	readImportPrelude,
	readImportTarget,
	readImportTargets,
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
