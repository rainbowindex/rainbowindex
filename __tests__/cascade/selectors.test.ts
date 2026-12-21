/**
 * How a variant's selector is put together (cascade/selectors.ts,
 * cascade/wrappers.ts): a template filled with its subject, a nesting chain
 * composed, a state put on each branch of a list — each read by the one
 * selector reader (vocabulary/selector-text.ts), so an escaped or quoted `&`
 * is text the selector compares against, wherever the selector came from. What
 * that reader answers is vocabulary/selector-text.test.ts's.
 */

import { describe, expect, it } from "vitest";
import {
	composeNesting,
	fillTemplate,
	subjectAsUniversal,
	withState,
} from "../../src/cascade/selectors.js";
import { resolveVariant } from "../../src/cascade/variants.js";
import {
	applyVariantWrappers,
	authoredSelector,
	stateWrapper,
} from "../../src/cascade/wrappers.js";
import { wrapperSelector } from "../helpers/engine/cascade.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { themeOf } from "../helpers/engine/theme.js";

describe("a template, filled", () => {
	it("takes the subject at each `&` that is not text", () => {
		expect(fillTemplate("&:hover", "X")).toBe("X:hover");
		expect(fillTemplate('[data-x="a&b"]', "X")).toBe('[data-x="a&b"]');
		expect(fillTemplate(String.raw`.a\&b`, "X")).toBe(String.raw`.a\&b`);
		expect(fillTemplate('&[data-x="&"]>&', "X")).toBe('X[data-x="&"]>X');
		expect(fillTemplate('&[data-x="a&b"]:is(& *)', ".c")).toBe('.c[data-x="a&b"]:is(.c *)');
		expect(fillTemplate(String.raw`.a\&b &`, ".c")).toBe(String.raw`.a\&b .c`);
		// A `$` in the subject is copied as written.
		expect(fillTemplate("& p", ".\\$x")).toBe(".\\$x p");
		// A quote that never closes is an ordinary character, as it is to the
		// class grammar.
		expect(fillTemplate("[x=it's&]", "X")).toBe("[x=it'sX]");
		expect(fillTemplate("[title=it's] &", ".c")).toBe("[title=it's] .c");
	});

	it("leaves a quoted `&` alone in the universal rewrite, which still spells the rest", () => {
		expect(subjectAsUniversal('[data-x="a&b"]')).toBe('[data-x="a&b"]');
		expect(subjectAsUniversal('&[data-x="a&b"]')).toBe('[data-x="a&b"]');
		expect(subjectAsUniversal("&>div")).toBe("* > div");
		expect(subjectAsUniversal(".a>&")).toBe(".a > *");
		expect(subjectAsUniversal("& p")).toBe("* p");
		expect(subjectAsUniversal("&&")).toBe("**");
	});

	it("composes a nesting chain, and puts a state on each branch", () => {
		expect(composeNesting([".card", ".title"])).toBe(".card .title");
		expect(composeNesting(["h1, h2", "&:hover"])).toBe("h1:hover, h2:hover");
		expect(composeNesting([".card", ".x &"])).toBe(".x .card");
		expect(composeNesting(['[data-x="&"]', "a"])).toBe('[data-x="&"] a');
		expect(composeNesting([])).toBe("");
		expect(withState(".card, .panel", ":hover")).toBe(".card:hover, .panel:hover");
	});

	it("puts a variant's state on each branch, an escaped paren's comma splitting none", () => {
		expect(applyVariantWrappers(".a\\(b, .c", [stateWrapper(":hover")])[0].selector).toBe(
			".a\\(b:hover, .c:hover",
		);
	});
});

describe("a selector whose only `&` is quoted", () => {
	it("follows the element, as a selector with no `&` does", () => {
		expect(authoredSelector('[data-x="a&b"]')).toEqual({
			kind: "state",
			selector: '&[data-x="a&b"]',
			state: '[data-x="a&b"]',
		});
	});

	it("keeps the element's own selector in a `@custom` variant", () => {
		const { css, warnings } = compileClasses(
			["quoted:flex"],
			themeOf('@custom quoted ([data-x="a&b"]);'),
		);
		expect(warnings).toEqual([]);
		expect(css).toContain('.quoted\\:flex[data-x="a&b"] {');
	});
});

describe("a boolean data-/aria- attribute", () => {
	it("is named in the name characters the class scanner reads", () => {
		const { css, warnings } = compileClasses([
			"data-café:flex",
			"aria-ふわっ:flex",
			"data-a_b:flex",
		]);
		expect(warnings).toEqual([]);
		expect(css).toContain(".data-café\\:flex[data-café] {");
		expect(css).toContain('.aria-ふわっ\\:flex[aria-ふわっ="true"] {');
		expect(css).toContain(".data-a_b\\:flex[data-a_b] {");
	});

	it("still opens with a letter", () => {
		const { css, codes } = compileClasses(["data-1x:flex", "data--x:flex"]);
		expect(css).toBe("");
		expect(codes).toEqual(["RI-1004", "RI-1004"]);
	});

	it("is refused for a character no attribute name holds", () => {
		const theme = themeOf();
		expect(wrapperSelector(resolveVariant("data-state", theme))).toBe("&[data-state]");
		expect(wrapperSelector(resolveVariant("aria-disabled", theme))).toBe('&[aria-disabled="true"]');
		expect(resolveVariant("data-]=evil", theme)).toBeNull();
		expect(resolveVariant("aria-]=evil", theme)).toBeNull();
	});
});
