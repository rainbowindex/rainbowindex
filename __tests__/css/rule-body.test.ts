import { describe, expect, it } from "vitest";
import { parseDeclaration, parseRuleBody } from "../../src/css/rule-body.js";

/**
 * The value `parseDeclaration` reads for `property` written over `value`,
 * which follows the colon as written: nothing trimmed before the read.
 */
function readValue(property: string, value: string): string {
	const declaration = parseDeclaration(`${property}:${value}`);
	if (declaration === null) throw new Error(`"${property}:${value}" reads as no declaration.`);
	return declaration.value;
}

describe("parseRuleBody", () => {
	it("reads statements and nested blocks in source order", () => {
		const body = parseRuleBody("color: red; &:hover { color: blue; @apply p-4 } padding: 0");
		expect(body.statements).toEqual(["color: red", "padding: 0"]);
		expect(body.blocks).toEqual([
			{ prelude: "&:hover", statements: ["color: blue", "@apply p-4"], blocks: [] },
		]);
	});

	it("reads a `;`, `{` or `}` in a string, a group or an escape as text", () => {
		const body = parseRuleBody(
			'content: "a;b{c}"; background: url(a;b); --x: \\;y; .a\\{b { color: red }',
		);
		expect(body.statements).toEqual(['content: "a;b{c}"', "background: url(a;b)", "--x: \\;y"]);
		expect(body.blocks.map((b) => b.prelude)).toEqual([".a\\{b"]);
	});

	it("collapses a prelude's whitespace and drops a block with none", () => {
		const body = parseRuleBody("@media  (min-width:\n 1px) { a: b } { c: d }");
		expect(body.blocks).toEqual([
			{ prelude: "@media (min-width: 1px)", statements: ["a: b"], blocks: [] },
		]);
	});
});

describe("parseDeclaration", () => {
	it("holds `!important` as a flag", () => {
		expect(parseDeclaration("color: red !important")).toEqual({
			property: "color",
			value: "red",
			important: true,
		});
		expect(parseDeclaration("color:\n  red")).toEqual({ property: "color", value: "red" });
		expect(parseDeclaration("not a declaration")).toBeNull();
		expect(parseDeclaration("color:")).toBeNull();
	});
});

describe("a declaration's value", () => {
	it("reads an escaped quote as a character, not as the start of a string", () => {
		expect(readValue("--x", '\\"a  b')).toBe('\\"a b');
		expect(readValue("content", '"a  b"  "c"')).toBe('"a  b" "c"');
	});

	it("is collapsed where a line wrap was authored", () => {
		expect(readValue("box-shadow", "var(--a, 0 0 #0000),\n\t\tvar(--b, 0 0 #0000)")).toBe(
			"var(--a, 0 0 #0000), var(--b, 0 0 #0000)",
		);
	});

	it("is left as it is when it needs no collapsing, the empty fallback spelled without its space", () => {
		const value = "var(--a, 0 0 #0000), var(--b, 0 0 #0000)";
		expect(readValue("box-shadow", value)).toBe(value);
		// The empty fallback is canonically spelled without the space, so the
		// spaced form a formatter may produce is brought to it.
		expect(readValue("filter", "var(--ri-blur, ) var(--ri-invert, )")).toBe(
			"var(--ri-blur,) var(--ri-invert,)",
		);
		expect(readValue("filter", "var(--ri-blur,) var(--ri-invert,)")).toBe(
			"var(--ri-blur,) var(--ri-invert,)",
		);
	});

	it.each([
		"var(--a, 0 0 #0000),\n\t\tvar(--b, 0 0 #0000)",
		"var(--ri-blur, ) var(--ri-invert, )",
		"1rem  \r\n 2rem , 3rem",
		'"a  b"  "c"',
	])("comes back unchanged from a second pass: %j", (value) => {
		const once = readValue("box-shadow", value);
		expect(readValue("box-shadow", once)).toBe(once);
	});

	it("has only what CSS calls whitespace collapsed", () => {
		// A form feed is a CSS line break; a no-break space is not whitespace to
		// CSS at all, and collapsing it would change the value, not its layout —
		// at the value's edges as much as between two words.
		expect(readValue("margin", "1rem\f2rem")).toBe("1rem 2rem");
		expect(readValue("margin", " \t1rem  2rem\n")).toBe("1rem 2rem");
		expect(readValue("margin", " 1rem ")).toBe(" 1rem ");
		expect(readValue("margin", "1rem   2rem")).toBe("1rem   2rem");
		expect(readValue("margin", "1rem  ,2rem")).toBe("1rem  ,2rem");
	});

	it("is never collapsed inside a string", () => {
		// Whitespace in a string is content, and a collapse there is the one
		// corruption that cannot be undone by looking at the output.
		expect(readValue("content", '"a  b"')).toBe('"a  b"');
		expect(readValue("content", '"a\\nb"  "c"')).toBe('"a\\nb" "c"');
	});

	it("keeps its line breaks for a property whose line breaks are the value", () => {
		// `grid-template-areas` draws the grid: each string is a row.
		const areas = '"head head"\n"nav  main"';
		expect(readValue("grid-template-areas", areas)).toBe(areas);
		expect(readValue("grid-template", areas)).toBe(areas);
	});
});
