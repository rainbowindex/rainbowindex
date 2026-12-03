/**
 * `readAssignedValue` (scanner/assigned-value.ts) — the value after a `class=`
 * or `className:` site, read by the quote rule of the region the site stands
 * in: JavaScript's in code, where a literal ends on its line, and markup's in
 * a tag or a string, where a value has no escapes and may span lines.
 */

import { describe, expect, test } from "vitest";
import { readAssignedValue } from "../../src/scanner/assigned-value.js";
import type { Site } from "../../src/scanner/sites.js";

/** A site in code, or in a tag, of a file `length` long. */
const inCode = (length: number): Site => ({ written: true, rule: "script", to: length });
const inTag = (length: number): Site => ({ written: true, rule: "markup", to: length });
/** `source` as a file with no JSX in it. */
const script = (source: string) => ({ source, jsx: undefined });
const read = (source: string, site = inCode(source.length)) =>
	readAssignedValue(script(source), 0, site);

describe("readAssignedValue", () => {
	test("a quoted value is a class list; a template or bracketed one is code", () => {
		expect(read(` "p-2 flex" `)).toEqual({
			value: "p-2 flex",
			end: 10,
			valueStart: 2,
			isClassList: true,
		});
		expect(read("`p-2`")).toMatchObject({ value: "`p-2`", isClassList: false });
		expect(read(`{a ? "x" : "y"}`)).toMatchObject({
			value: `a ? "x" : "y"`,
			valueStart: 1,
			isClassList: false,
		});
		expect(read(`{open`)).toBeNull();
		expect(read(`   `)).toBeNull();
	});

	test("a bare word is a class list in markup, and an identifier in code", () => {
		const bare = `flex,`;
		expect(read(bare, inTag(bare.length))).toEqual({
			value: "flex",
			end: 3,
			valueStart: 0,
			isClassList: true,
		});
		expect(read(bare)).toEqual({ value: "flex", end: 3, valueStart: 0, isClassList: false });
	});

	test("in code, a quoted value ends on its line; in a tag it spans lines and has no escapes", () => {
		const multiline = `"flex\n  gap-2" next`;
		expect(read(multiline)).toMatchObject({ value: "flex", end: 4 });
		expect(read(multiline, inTag(multiline.length))).toMatchObject({
			value: "flex\n  gap-2",
			end: multiline.indexOf('" next'),
		});
		const escaped = `"a\\" b"`;
		expect(read(escaped)?.value).toBe(`a\\" b`);
		expect(read(escaped, inTag(escaped.length))?.value).toBe("a\\");
	});

	test("a value that does not close runs to where its rule stops it, its last character kept", () => {
		expect(read(`"p-2 flex`)).toMatchObject({ value: "p-2 flex", end: 8 });
		expect(read(`"p-2 flex`, inTag(9))).toMatchObject({ value: "p-2 flex", end: 8 });
	});

	test("reads nothing past the site's bound", () => {
		// A site in a comment or a string is read within it: a bracket that closes
		// only past the comment is no value, and a quote is closed at the bound.
		expect(
			readAssignedValue(script(`{a} b`), 0, { written: false, rule: "markup", to: 2 }),
		).toBeNull();
		expect(
			readAssignedValue(script(`"a b" c`), 0, { written: false, rule: "markup", to: 3 }),
		).toMatchObject({ value: "a ", end: 2 });
		expect(
			readAssignedValue(script(` x`), 0, { written: false, rule: "markup", to: 1 }),
		).toBeNull();
	});
});
