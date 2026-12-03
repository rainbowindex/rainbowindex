/**
 * A value's calls (src/css/calls.ts): where a call starts, which of several
 * it is, and where its argument ends — read as code, so a call spelled inside a
 * string or a comment is text.
 */

import { describe, expect, it } from "vitest";
import { DIRECTIVE_TEXT, STYLESHEET } from "../../src/css/lexer.js";
import {
	balancedCalls,
	callAt,
	hasMathFunction,
	isCallTo,
	rewriteCalls,
	wholeCall,
} from "../../src/css/calls.js";
import { functionValue } from "../helpers/functions.js";
import { themeOf } from "../helpers/theme.js";

const found = (value: string, names: string | readonly string[]) =>
	balancedCalls(value, names).map(({ name, inner }) => [name, inner]);

describe("balancedCalls", () => {
	it("finds each call and its argument, trimmed of CSS whitespace", () => {
		expect(found("a(1) b( 2 ) a(3)", "a")).toEqual([
			["a", "1"],
			["a", "3"],
		]);
	});

	it("finds several names in source order", () => {
		expect(found("--value(a) x --modifier(b) --value(c)", ["--value", "--modifier"])).toEqual([
			["--value", "a"],
			["--modifier", "b"],
			["--value", "c"],
		]);
	});

	it("reads a call inside a string, a comment or after an escape as text", () => {
		expect(found('content: "--value(a)"', "--value")).toEqual([]);
		expect(found("/* --value(a) */ x", "--value")).toEqual([]);
		expect(found(String.raw`\--value(a)`, "--value")).toEqual([]);
		expect(found('"--value(a)" --value(b)', "--value")).toEqual([["--value", "b"]]);
	});

	it("reads `//` as a comment only where the text it is given is read that way", () => {
		const text = "// --value(a)\n--value(b)";
		expect(found(text, "--value")).toEqual([
			["--value", "a"],
			["--value", "b"],
		]);
		expect(balancedCalls(text, "--value", DIRECTIVE_TEXT).map((call) => call.inner)).toEqual(["b"]);
	});

	it("takes a call nested in another's argument as part of it, and stops at one left open", () => {
		expect(found("a(a(1)) a(2", "a")).toEqual([["a", "a(1)"]]);
	});

	it("finds a name as callAt reads one: in any case but a dashed one, and only where a name starts", () => {
		// A function's name is ASCII case-insensitive, a dashed one case-sensitive.
		expect(found("VAR(--a) Var(--b)", "var")).toEqual([
			["var", "--a"],
			["var", "--b"],
		]);
		expect(found("--Spacing(1) --spacing(2)", "--spacing")).toEqual([["--spacing", "2"]]);
		// `--my-var(…)` is a call of `--my-var`, and `2--spacing(…)` a dimension.
		expect(found("--my-var(--a) var(--b)", "var")).toEqual([["var", "--b"]]);
		expect(found("2--spacing(1) -(--spacing(2))", "--spacing")).toEqual([["--spacing", "2"]]);
	});

	it("reads no `//` inside a call as a comment, however the text around it is read", () => {
		const text = "--value(//a) --value(b)";
		for (const lex of [DIRECTIVE_TEXT, STYLESHEET]) {
			expect(balancedCalls(text, "--value", lex).map((call) => call.inner)).toEqual(["//a", "b"]);
		}
	});
});

describe("one call's offsets", () => {
	it("are the same for each reader: `end` is just past the `)`, and `close` is on it", () => {
		const text = "x var( --a ) y";
		const [found] = balancedCalls(text, "var");
		expect(found).toEqual(callAt(text, 2));
		expect(found).toEqual({ name: "var", start: 2, argStart: 6, close: 11, end: 12, inner: "--a" });
		expect(text.slice(found.start, found.end)).toBe("var( --a )");
		expect(wholeCall("var( --a )")).toEqual({
			name: "var",
			start: 0,
			argStart: 4,
			close: 9,
			end: 10,
			inner: "--a",
		});
	});
});

describe("whether a value calls a math function", () => {
	it.each([
		["calc(1px + 2px)", true],
		["min(1px,2px)", true],
		["round(nearest, 1.5px, 1px)", true],
		["var(--x, calc(1px))", true],
		// A function's name is ASCII case-insensitive.
		["CALC(1px)", true],
		["Min(1px, 2px)", true],
		["1.5rem", false],
		["minimal", false],
		["(min)", false],
		// Only where a name starts.
		["my-min(1)", false],
		["1.5rem(1)", false],
		// As code: not in a string, and not with a space before its parenthesis.
		['"calc(1)"', false],
		["calc (1)", false],
	])("%j", (value, expected) => {
		expect(hasMathFunction(value)).toBe(expected);
	});
});

describe("whether a value opens with a call of a name", () => {
	it.each([
		["var(--x)", "var", 0, true],
		["VAR(--x)", "var", 0, true],
		["var(--x) 1", "var", 0, true],
		["var (--x)", "var", 0, false],
		["variable(--x)", "var", 0, false],
		["--Var(1)", "--var", 0, false],
		["a,var(--x)", "var", 2, true],
	])("%j %s at %i", (value, name, at, expected) => {
		expect(isCallTo(value, name, at)).toBe(expected);
	});
});

describe("rewriteCalls", () => {
	it("rewrites code and leaves a call spelled in a string as written", () => {
		expect(rewriteCalls('x(1) "x(2)" x(3)', "x", ({ inner }) => `[${inner}]`)).toBe(
			'[1] "x(2)" [3]',
		);
	});

	it("looks inside a call it leaves alone", () => {
		expect(
			rewriteCalls("var(--a, x(1))", ["var", "x"], (call) => (call.name === "x" ? "y" : null)),
		).toBe("var(--a, y)");
	});
});

describe("compileCSSFunctions over strings and comments", () => {
	const theme = themeOf("");

	it("compiles a function in code and leaves one spelled inside a string", () => {
		expect(functionValue('content: "--spacing(4)"; margin: --spacing(4)', theme)).toBe(
			'content: "--spacing(4)"; margin: calc(4 * var(--spacing))',
		);
	});

	it("neither rewrites nor reports a function a comment mentions", () => {
		const css = "/* --theme(--nope) */ color: red;";
		expect(functionValue(css, theme)).toBe(css);
	});
});
