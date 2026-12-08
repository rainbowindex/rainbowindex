/**
 * JSON with comments (src/jsonc.ts): the dialect's comments and strings end
 * where JSON says they do, so a `//` or `/*` inside a string is text and an
 * apostrophe inside a comment opens nothing.
 */

import { describe, expect, it } from "vitest";
import { parseJSONC, parseJSONCObject } from "../../src/jsonc.js";

describe("parseJSONC", () => {
	it.each<[string, string, unknown]>([
		[
			"comments taken out and strings left as written",
			`{
				// don't read this as a string
				"a": "https://x.dev/*not a comment*/", /* a block */
				"b": ["// kept", ",}", "\\" quoted // still the string"],
				"c": { "@/*": ["./src/*"] }
			}`,
			{
				a: "https://x.dev/*not a comment*/",
				b: ["// kept", ",}", '" quoted // still the string'],
				c: { "@/*": ["./src/*"] },
			},
		],
		[
			"a comma before a closing bracket, across whitespace and comments",
			'{ "a": [1, 2,\n], "b": { "c": 1, /* why */ }, }',
			{ a: [1, 2], b: { c: 1 } },
		],
		["an unclosed block comment, to the end", '{ "a": 1 } /* trailing', { a: 1 }],
		["a byte-order mark, skipped", '﻿{ "a": "//x" }', { a: "//x" }],
		[
			"a line comment ended by a carriage return, a bracket inside it nothing",
			'{ "a": 1, // (it\'s\r "b": [2,\r\n] }',
			{ a: 1, b: [2] },
		],
		// Not JSONC: undefined, rather than a throw.
		["an unfinished object", "{ nope", undefined],
		["no text", "", undefined],
		["single quotes", "{ 'a': 1 }", undefined],
		["a comma with no value before it", "{ nope, }", undefined],
	])("reads %s", (_what, text, expected) => {
		expect(parseJSONC(text)).toEqual(expected);
	});
});

describe("parseJSONCObject", () => {
	it("reads an object, and answers undefined for no text, no JSONC, or anything else", () => {
		expect(parseJSONCObject('{ "a": 1, // b\n}')).toEqual({ a: 1 });
		for (const nothing of [undefined, "{ nope", "[1]", "null", "1"]) {
			expect(parseJSONCObject(nothing), String(nothing)).toBeUndefined();
		}
	});
});
