/**
 * JSON with comments, read through the CSS lexer: the dialect's comments and
 * strings end where the lexer says they do, so a `//` or `/*` inside a string
 * is text and an apostrophe inside a comment opens nothing.
 */

import { describe, expect, it } from "vitest";
import { parseJSONC } from "../../src/jsonc.js";

describe("parseJSONC", () => {
	it("reads comments and trailing commas, and leaves string contents as written", () => {
		const text = `{
			// a line comment
			"a": "https://x.dev/*not a comment*/", /* a block */
			"b": ["// kept", ",}", "\\" quoted",],
			"c": { "d": 1, },
		}`;
		expect(parseJSONC(text)).toEqual({
			a: "https://x.dev/*not a comment*/",
			b: ["// kept", ",}", '" quoted'],
			c: { d: 1 },
		});
	});

	it("answers undefined for a text that is not one, rather than throwing", () => {
		expect(parseJSONC("{ nope")).toBeUndefined();
		expect(parseJSONC("")).toBeUndefined();
	});
});

describe("parseJSONC, at the edges", () => {
	it("takes out comments and leaves strings as written", () => {
		const text = [
			"{",
			"  // don't read this as a string",
			'  "url": "https://cdn.example/*not-a-comment*/x", /* block */',
			'  "quote": "a\\"b // still the string",',
			'  "paths": { "@/*": ["./src/*"] }',
			"}",
		].join("\n");
		expect(parseJSONC(text)).toEqual({
			url: "https://cdn.example/*not-a-comment*/x",
			quote: 'a"b // still the string',
			paths: { "@/*": ["./src/*"] },
		});
	});

	it("takes out a comma before a closing bracket, across whitespace and comments", () => {
		expect(parseJSONC('{ "a": [1, 2,\n], "b": { "c": 1, /* why */ }, }')).toEqual({
			a: [1, 2],
			b: { c: 1 },
		});
		expect(parseJSONC('{ "a": ",}" }')).toEqual({ a: ",}" });
	});

	it("reads an unclosed block comment to the end, and a text that is not JSON as undefined", () => {
		expect(parseJSONC('{ "a": 1 } /* trailing')).toEqual({ a: 1 });
		expect(parseJSONC("{ 'a': 1 }")).toBeUndefined();
		expect(parseJSONC("{ nope, }")).toBeUndefined();
	});

	it("skips a byte-order mark, and keeps a string holding `//` as content", () => {
		expect(parseJSONC('\uFEFF{ "a": "//x" }')).toEqual({ a: "//x" });
	});
});
