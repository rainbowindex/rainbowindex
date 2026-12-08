import { describe, expect, it } from "vitest";
import { compileFunctions, functionValue, themeRefuses, themeValue } from "./functions.js";
import { themeOf } from "./theme.js";

describe("compileFunctions", () => {
	it("compiles a value's function calls, with nothing reported", () => {
		expect(compileFunctions("--spacing(4)")).toMatchObject({
			value: "calc(4 * var(--spacing))",
			codes: [],
			found: [],
		});
	});

	it("hands back what a call reported, by code and as the diagnostic", () => {
		const compiled = compileFunctions("--spacing(abc)");
		expect(compiled.codes).toHaveLength(1);
		expect(compiled.found[0]?.code).toBe(compiled.codes[0]);
	});
});

describe("functionValue", () => {
	it("is the compiled value of a call that compiled quietly", () => {
		expect(functionValue("--spacing(4)")).toBe("calc(4 * var(--spacing))");
	});

	it("throws for a call that warned, naming the loud reader", () => {
		expect(() => functionValue("--spacing(abc)")).toThrow(/compileFunctions\(\)[\s\S]*\[RI-/);
	});
});

describe("themeRefuses", () => {
	const theme = themeOf("@breakpoint { md: 48rem; }");

	it("is nothing for a name the theme answers, inline or not", () => {
		expect(themeRefuses("--breakpoint-md", theme)).toEqual([]);
		expect(themeRefuses("--breakpoint-md", theme, true)).toEqual([]);
	});

	it("names the refusal: a name the theme does not know, or one with no literal to inline", () => {
		expect(themeRefuses("--breakpoint-nope", theme)).toEqual(["RI-2001"]);
		expect(themeRefuses("--color-primary", theme, true)).toEqual(["RI-2002"]);
	});
});

describe("themeValue", () => {
	const theme = themeOf("@breakpoint { md: 48rem; }");

	it("is what --theme() writes, or inlines", () => {
		expect(themeValue("--breakpoint-md", theme)).toBe("var(--breakpoint-md)");
		expect(themeValue("--breakpoint-md", theme, true)).toBe("48rem");
	});

	it("throws for a refusal, naming the reader that returns its code", () => {
		expect(() => themeValue("--breakpoint-nope", theme)).toThrow(/themeRefuses\(\)[\s\S]*\[RI-/);
	});
});
