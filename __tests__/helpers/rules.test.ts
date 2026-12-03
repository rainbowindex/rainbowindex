import { describe, expect, it } from "vitest";
import { compareCascadeKeys } from "../../src/cascade/ordering.js";
import { compileClassMemo } from "../../src/engine/class-entry.js";
import { cascadeKeyOf } from "./cascade.js";
import { compileClasses, ruleText, rulesOf } from "./rules.js";
import { defaultTheme, themeOf } from "./theme.js";

describe("compileClasses", () => {
	it("compiles markup's way — variants and `!` applied — with the rules as one text", () => {
		const result = compileClasses(["hover:px-4", "mt-2!"]);
		expect(result.rules).toHaveLength(2);
		expect(result.css).toBe(rulesOf(result));
		expect(result.css).toContain(":hover");
		expect(result.css).toMatch(/margin-block-start: [^;]+ !important/);
		expect(result.codes).toEqual([]);
	});

	it("takes the theme as the CSS that declares it", () => {
		const { css } = compileClasses(["tablet:px-4"], "@breakpoint { tablet: 50rem; }");
		expect(css).toContain("50rem");
	});

	it("returns the warnings a compile raised, with their codes", () => {
		const { codes, rules } = compileClasses(["foo-[3px]"]);
		expect(rules).toHaveLength(0);
		expect(codes).toEqual(["RI-1002"]);
	});
});

describe("ruleText", () => {
	it("is the one rule a class compiles to", () => {
		expect(ruleText("px-4")).toBe(compileClasses(["px-4"]).rules[0].css);
	});

	it("is null for a class that compiles to nothing", () => {
		expect(ruleText("not-a-utility")).toBeNull();
	});

	it("throws for a class that warns", () => {
		expect(() => ruleText("foo-[3px]")).toThrow(/compileClasses\(\)[\s\S]*RI-1002/);
	});
});

describe("cascadeKeyOf", () => {
	const theme = themeOf("@breakpoint { md: 48rem; }");

	it("places a rule under its variants, as a compile places it", () => {
		const base = cascadeKeyOf(["padding"]);
		const hover = cascadeKeyOf(["padding"], ["hover"]);
		expect(compareCascadeKeys(base, hover)).toBeLessThan(0);
		expect(compareCascadeKeys(cascadeKeyOf(["padding"], ["md"], theme), base)).toBeGreaterThan(0);
		expect(compileClassMemo("hover:p-4", defaultTheme())).toMatchObject({ order: hover });
	});

	it("throws for a variant nothing answers, naming it", () => {
		expect(() => cascadeKeyOf(["padding"], ["hovr"])).toThrow(/"hovr"/);
	});
});
