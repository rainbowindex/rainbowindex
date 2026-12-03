/**
 * Where a variant's selector places the element, read by the one selector
 * reader (vocabulary/selector-text.ts): an `&` inside a quoted string is
 * text the selector compares against, wherever the selector came from. How
 * a template is filled (cascade/selectors.ts) is vocabulary/selector-text.test.ts's,
 * beside the reading it fills by.
 */

import { describe, expect, it } from "vitest";
import { listVariants, resolveVariant } from "../../src/cascade/variants.js";
import { atRuleOf, wrapperSelector } from "../helpers/cascade.js";
import { resolveWidthVariant } from "../../src/cascade/width.js";
import { authoredSelector } from "../../src/cascade/wrappers.js";
import { compileClasses } from "../helpers/rules.js";
import { themeOf } from "../helpers/theme.js";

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

describe("listVariants", () => {
	const theme = themeOf("@breakpoint { tablet: 50rem; wide: 100vw; }");

	it("lists a breakpoint and its container query as they resolve", () => {
		const listed = new Map(listVariants(theme).map((variant) => [variant.name, variant]));
		for (const name of ["tablet", "@tablet", "wide", "@wide"]) {
			expect(listed.get(name)?.wraps, name).toBe(
				atRuleOf(resolveWidthVariant(name, theme)?.wrapper ?? null),
			);
		}
		expect(listed.get("tablet")).toEqual({
			name: "tablet",
			kind: "breakpoint",
			wraps: "@media (min-width: 50rem)",
		});
		expect(listed.get("@tablet")).toEqual({
			name: "@tablet",
			kind: "container",
			wraps: "@container (min-width: 50rem)",
		});
	});
});
