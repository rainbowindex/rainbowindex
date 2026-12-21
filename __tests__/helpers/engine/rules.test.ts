import { describe, expect, it } from "vitest";
import {
	compileClasses,
	compiledRuleText,
	expectRefused,
	ruleShape,
	rulesOf,
	selectorOf,
} from "./rules.js";
import { shippedDefaults } from "./theme.js";

describe("compileClasses", () => {
	it("compiles markup's way — variants and `!` applied — with the rules as one text", () => {
		const result = compileClasses(["hover:px-4", "mt-2!"]);
		expect(result.rules).toHaveLength(2);
		expect(result.css).toBe(rulesOf(result));
		expect(result.css).toContain(":hover");
		expect(result.css).toMatch(/margin-block-start: [^;]+ !important/);
		expect(result.codes).toEqual([]);
	});

	it("lists each rule's selector, in emission order", () => {
		const result = compileClasses(["hover:px-4", "px-4"]);
		expect(result.selectors).toEqual(result.rules.map((rule) => rule.selector));
		expect(result.selectors).toEqual([".px-4", ".hover\\:px-4:hover"]);
	});

	it("takes the theme as the CSS that declares it, or the shipped defaults for none", () => {
		const { css } = compileClasses(["tablet:px-4"], "@breakpoint { tablet: 50rem; }");
		expect(css).toContain("50rem");
		expect(compileClasses(["px-4"], "").css).toBe(compileClasses(["px-4"], shippedDefaults()).css);
	});

	it("returns the warnings a compile raised, with their codes", () => {
		const { codes, rules } = compileClasses(["foo-[3px]"]);
		expect(rules).toHaveLength(0);
		expect(codes).toEqual(["RI-1002"]);
	});
});

describe("compiledRuleText", () => {
	it("is the one rule a class compiles to", () => {
		expect(compiledRuleText("px-4")).toBe(compileClasses(["px-4"]).rules[0].css);
	});

	it("is null for a class that compiles to nothing", () => {
		expect(compiledRuleText("not-a-utility")).toBeNull();
	});

	it("throws for a class that warns", () => {
		expect(() => compiledRuleText("foo-[3px]")).toThrow(/compileClasses\(\)[\s\S]*RI-1002/);
	});
});

describe("ruleShape and selectorOf", () => {
	it("read the one rule a class compiles to, its at-rules apart", () => {
		const shape = ruleShape("md:px-4", "@breakpoint { md: 48rem; }");
		expect(shape.wrappers).toHaveLength(1);
		expect(shape.wrappers[0]).toContain("48rem");
		expect(shape.selector).toBe(".md\\:px-4");
		expect(selectorOf("md:px-4", "@breakpoint { md: 48rem; }")).toBe(shape.selector);
	});

	it("take the shipped defaults for no theme, and the theme itself as given", () => {
		expect(selectorOf("hover:px-4")).toBe(selectorOf("hover:px-4", shippedDefaults()));
	});

	it("throw for a class that compiles to no rule", () => {
		expect(() => selectorOf("not-a-utility")).toThrow(/read 0 rules/);
	});
});

describe("expectRefused", () => {
	it("holds for a class that compiles to nothing and says so", () => {
		expectRefused("hovr:px-4");
		expectRefused("foo-[3px]", ["RI-1002"]);
		expectRefused("not-a-utility", []);
	});

	it("fails for a class that compiles", () => {
		expect(() => expectRefused("px-4")).toThrow();
	});
});
