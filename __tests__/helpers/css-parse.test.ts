import { describe, expect, it } from "vitest";
import {
	cssWarnings,
	declaredProperties,
	lowered,
	normalized,
	parsed,
	parseError,
	ruleKinds,
} from "./css-parse.js";

describe("the parse oracle", () => {
	it("prints CSS it accepts, and throws on CSS it does not", () => {
		expect(parsed(".a { color: red }")).toContain("color: red");
		expect(parsed(".a { color: red }", { minify: true })).toBe(".a{color:red}");
		expect(() => parsed(".a { color: (red }")).toThrow("Unexpected token CloseCurlyBracket");
	});

	it("says why a text does not parse, and null when it does", () => {
		expect(parseError(".a { color: red }")).toBeNull();
		expect(parseError(".a { color: (red }")).toEqual(expect.any(String));
	});

	it("lists every problem, recovering past each one", () => {
		expect(cssWarnings(".a { color: red }")).toEqual([]);
		expect(cssWarnings(".a{} @media ( {")).toEqual([
			"Invalid media query",
			"Unexpected token Semicolon",
		]);
	});

	it("prints two spellings of one meaning the same", () => {
		expect(normalized(".a{color:red}")).toBe(normalized(".a {\n\tcolor: red;\n}"));
	});

	it("reads the declarations and the rules it parses", () => {
		expect(declaredProperties(".a { color: red; margin: 0 } .b { padding: 1px }")).toEqual([
			"color",
			"margin",
			"padding",
		]);
		expect(ruleKinds("@media (min-width: 1px) { .a { color: red } }")).toEqual(["media", "style"]);
	});

	it("lowers for a target that predates nesting", () => {
		expect(lowered(".a { & .b { color: red } }", { chrome: 100 << 16 })).toContain(".a .b");
	});
});
