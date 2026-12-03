/**
 * One policy for text that lands in a selector or an at-rule prelude
 * (vocabulary/selector-text.ts): `{`, `}` and `;` are never selector
 * text, an unbalanced parenthesis is a way out of the `:has()` a bracket sits
 * in, and every spelling that takes such text — the arbitrary variant, the
 * compound brackets, `supports-[…]`, a `@custom` declaration — answers the
 * same way: it refuses the text rather than strip part of it.
 */

import { describe, expect, it } from "vitest";
import { resolveVariant } from "../../src/cascade/variants.js";
import { atRuleOf, wrapperSelector } from "../helpers/cascade.js";
import { applyVariantWrappers, stateWrapper } from "../../src/cascade/wrappers.js";
import { compileCustomVariant } from "../../src/cascade/variants/custom.js";
import {
	atRuleText,
	hasNestingSelector,
	plainSelectorText,
	bracketSelectorText,
	readArbitraryVariant,
	splitSelectorList,
	stylesSubject,
} from "../../src/vocabulary/selector-text.js";
import {
	isSelectorList,
	fillTemplate,
	nestedSelector,
	subjectAsUniversal,
	withState,
} from "../../src/cascade/selectors.js";
import { riFor } from "../helpers/merge.js";
import { compileClasses, expectRefused } from "../helpers/rules.js";
import { defaultTheme } from "../helpers/theme.js";

const theme = defaultTheme();

describe("bracketSelectorText", () => {
	it("decodes a bracket's underscores and refuses what cannot be selector text", () => {
		expect(bracketSelectorText(`[${".a_.b"}]`)).toBe(".a .b");
		expect(bracketSelectorText(`[${":not(:disabled)"}]`)).toBe(":not(:disabled)");
		for (const inner of ["", ".a{", ".a}", ".a;", ".a)", "(.a", ".a".repeat(300)]) {
			expect(bracketSelectorText(`[${inner}]`), JSON.stringify(inner)).toBeNull();
		}
	});

	it("judges authored text without decoding it", () => {
		expect(plainSelectorText("&[data-state=my_value]", 2_000)).toBe("&[data-state=my_value]");
		expect(plainSelectorText("&:hover, &:focus", 2_000)).toBe("&:hover, &:focus");
		expect(plainSelectorText("&:is(.a", 2_000)).toBeNull();
		expect(plainSelectorText("{};", 2_000)).toBeNull();
	});

	it("admits only the at-rules that can wrap a rule", () => {
		expect(atRuleText("@media (width >= 40rem)")).toBe("@media (width >= 40rem)");
		expect(atRuleText("@supports (display: grid)")).not.toBeNull();
		expect(atRuleText("@import url(x)")).toBeNull();
		expect(atRuleText("@charset 'utf-8'")).toBeNull();
	});
});

describe("every spelling that takes selector text answers a structure-breaker the same way", () => {
	it.each([
		"has-[.a{]",
		"has-[.a;]",
		"not-[.a}]",
		"in-[.a{]",
		"group-[.a;]",
		"peer-[.a{]",
		"data-[state=open;color:red]",
		"data-[state={open}]",
		"aria-[label={bad}]",
		"supports-[display:grid;]",
		"supports-[display:grid}]",
		"[.a{]",
		"[&_p;]",
	])("%s is an unknown variant", (variant) => {
		// Stripping the offending character let `data-[state=open;color:red]`
		// resolve to `[data-state=opencolor:red]`, a selector the author never
		// wrote; rejecting is what the arbitrary variant always did.
		expect(resolveVariant(variant, theme)).toBeNull();
		expectRefused(`${variant}:flex`);
	});

	it.each([
		// A `)` that closes the `:has()` the bracket sits in, and a `(` that never closes.
		"has-[.foo):not(.safe]",
		"has-[.foo(bar]",
		"not-[.foo)]",
		// Nothing to test at all.
		"data-[]",
	])("%s resolves to no wrapper: its parentheses are not balanced, or it is empty", (variant) => {
		expect(resolveVariant(variant, theme)).toBeNull();
	});

	it("still resolves the text those spellings are for, balanced parentheses included", () => {
		expect(wrapperSelector(resolveVariant("has-[.a_.b]", theme))).toBe("&:has(.a .b)");
		expect(wrapperSelector(resolveVariant("has-[input:focus]", theme))).toBe("&:has(input:focus)");
		expect(wrapperSelector(resolveVariant("has-[:not(:disabled)]", theme))).toBe(
			"&:has(:not(:disabled))",
		);
		expect(atRuleOf(resolveVariant("supports-[display:grid]", theme))).toBe(
			"@supports (display:grid)",
		);
		expect(wrapperSelector(resolveVariant("data-[state=open]", theme))).toBe("&[data-state=open]");
		expect(wrapperSelector(resolveVariant("[&_p]", theme))).toBe("& p");
	});

	it("holds a @custom declaration to the same policy, as written", () => {
		// An underscore in a declaration is an underscore: nothing is decoded.
		// (A list of selectors, and a parenthesis left open, are cascade/variants
		// .test.ts's "compileCustomVariant".)
		expect(
			compileCustomVariant({ kind: "selector", name: "u", selector: "&[data-state=my_value]" }),
		).toMatchObject({
			wrapper: { selector: "&[data-state=my_value]" },
		});
		expect(
			compileCustomVariant({ kind: "selector", name: "brace", selector: "&.a { color: red }" }),
		).toHaveProperty("problem");
		expect(
			compileCustomVariant({
				kind: "at-rule",
				name: "at",
				selector: "&:hover",
				atRule: "@media (x) { }",
			}),
		).toHaveProperty("problem");
		expect(compileCustomVariant({ kind: "selector", name: "empty", selector: "" })).toEqual({
			problem: expect.objectContaining({
				code: "RI-1052",
				message: '[RI-1052] @custom "empty" has no selector. The variant was skipped.',
			}),
		});
	});
});

/**
 * What in selector text is syntax is read once: an escaped character and a
 * closed quoted string are text. The compound brackets, the relational ones and
 * the arbitrary variant each read it through this one reader, so none takes a
 * quoted `&` for the nesting selector.
 */
describe("a quoted `&` is text to every spelling", () => {
	it("is found by one reader", () => {
		expect(fillTemplate("&:hover", "X")).toBe("X:hover");
		expect(fillTemplate('[data-x="a&b"]', "X")).toBe('[data-x="a&b"]');
		expect(fillTemplate(String.raw`.a\&b`, "X")).toBe(String.raw`.a\&b`);
		expect(fillTemplate('&[data-x="&"]>&', "X")).toBe('X[data-x="&"]>X');
		expect(fillTemplate('&[data-x="a&b"]:is(& *)', ".c")).toBe('.c[data-x="a&b"]:is(.c *)');
		expect(fillTemplate(String.raw`.a\&b &`, ".c")).toBe(String.raw`.a\&b .c`);
		// A `$` in the subject is copied as written.
		expect(fillTemplate("& p", ".\\$x")).toBe(".\\$x p");
		expect(hasNestingSelector('[data-x="a&b"]')).toBe(false);
		expect(hasNestingSelector('[data-x="a&b"]_&')).toBe(true);
		// A quote that never closes is an ordinary character, as it is to the
		// class grammar.
		expect(fillTemplate("[x=it's&]", "X")).toBe("[x=it'sX]");
		expect(fillTemplate("[title=it's] &", ".c")).toBe("[title=it's] .c");
	});

	it("is left alone by the universal rewrite, which still spells the rest", () => {
		expect(subjectAsUniversal('[data-x="a&b"]')).toBe('[data-x="a&b"]');
		expect(subjectAsUniversal('&[data-x="a&b"]')).toBe('[data-x="a&b"]');
		expect(subjectAsUniversal("&>div")).toBe("* > div");
		expect(subjectAsUniversal(".a>&")).toBe(".a > *");
		expect(subjectAsUniversal("& p")).toBe("* p");
		expect(subjectAsUniversal("&&")).toBe("**");
	});

	it.each([
		['has-[[data-x="a&b"]]', '&:has([data-x="a&b"])'],
		['not-[[data-x="a&b"]]', '&:not([data-x="a&b"])'],
		['in-[[data-x="a&b"]]', ':where([data-x="a&b"]) &'],
		['group-[[data-x="a&b"]]', '.group:is([data-x="a&b"]) &'],
		['peer-[[data-x="a&b"]]', '.peer:is([data-x="a&b"]) ~ &'],
		['[[data-x="a&b"]]', '&:is([data-x="a&b"])'],
	])("%s resolves to %s", (variant, selector) => {
		expect(wrapperSelector(resolveVariant(variant, theme))).toBe(selector);
	});

	it("reaches the stylesheet with the quoted `&` as written", () => {
		const { rules } = compileClasses(['has-[[data-x="a&b"]]:flex', 'group-[[data-x="a&b"]]:flex']);
		expect(rules.map((rule) => rule.selector)).toEqual([
			'.group:is([data-x="a&b"]) .group-\\[\\[data-x\\=\\"a\\&b\\"\\]\\]\\:flex',
			'.has-\\[\\[data-x\\=\\"a\\&b\\"\\]\\]\\:flex:has([data-x="a&b"])',
		]);
	});

	it("leaves the merge's namespace where the cascade puts the rule", () => {
		// Same element, same specificity: the two share a namespace, as they do
		// with any other test on the element.
		expect(riFor()('[[data-x="a&b"]]:hover:p-2 hover:[[data-x="a&b"]]:p-4')).toBe(
			'hover:[[data-x="a&b"]]:p-4',
		);
	});
});

describe("a quoted parenthesis is text to the balance check", () => {
	it("admits a closed string holding one, and still refuses one left open", () => {
		expect(bracketSelectorText(`[${'[data-x=")"]'}]`)).toBe('[data-x=")"]');
		expect(wrapperSelector(resolveVariant('has-[[data-x=")"]]', theme))).toBe(
			'&:has([data-x=")"])',
		);
		// Unclosed, the quote is an ordinary character and the `)` counts.
		expect(bracketSelectorText(`[${'[data-x=")]'}]`)).toBeNull();
		expect(bracketSelectorText(`[${String.raw`.a\(`}]`)).toBe(String.raw`.a\(`);
	});
});

describe("a delimiter left open is no selector text", () => {
	// CSS reads a delimiter left open as holding the rest of the stylesheet. The
	// policy counted parentheses alone, so a bracket left open, a paren closed
	// inside a bracket, and a quote left open all reached the stylesheet, and the
	// stylesheet failed to parse after them.
	it("refuses a bracket or a quote left open, and a closer of the wrong kind", () => {
		for (const text of ["&[data-x", "(.a[)]", "[x=it's]", ".a)", "(.a"]) {
			expect(plainSelectorText(text, 2_000), text).toBeNull();
		}
		expect(plainSelectorText('[data-x=")"]', 2_000)).toBe('[data-x=")"]');
		expect(plainSelectorText(String.raw`.a\(`, 2_000)).toBe(String.raw`.a\(`);
	});

	it("is the answer of every spelling that takes selector text", () => {
		expect(resolveVariant("has-[(.a[)]]", theme)).toBeNull();
		expect(compileCustomVariant({ kind: "selector", name: "open", selector: "&[data-x" })).toEqual({
			problem: expect.objectContaining({
				code: "RI-1052",
				message: expect.stringContaining("leaves a parenthesis, a bracket or a quote open"),
			}),
		});
	});
});

describe("the reader of selector text", () => {
	it("splits a list at the commas outside every paren, bracket and string", () => {
		expect(splitSelectorList(":is(a, b), [x=','] , c")).toEqual([":is(a, b)", "[x=',']", "c"]);
		expect(splitSelectorList(".a")).toEqual([".a"]);
		expect(splitSelectorList(" , ")).toEqual([]);
		// Read as a class's bracket is: a quote that never closes is a character,
		// and a comment is not read — no selector the engine splits carries one.
		// The CSS lexer, which split lists before, ran the quote to the end of its
		// line and skipped the comment.
		expect(splitSelectorList(".a[x='],.b")).toEqual([".a[x=']", ".b"]);
		expect(splitSelectorList("a /* , */ b")).toEqual(["a /*", "*/ b"]);
	});

	it("asks whether text is a list one way, a comma outside every paren and bracket", () => {
		expect(isSelectorList("&:hover, &:focus")).toBe(true);
		expect(isSelectorList("&:hover,")).toBe(true);
		expect(isSelectorList(":is(a, b)")).toBe(false);
		expect(isSelectorList('[x=","]')).toBe(false);
	});

	it("says whether a selector styles the element `&` stands for", () => {
		for (const selector of ["&:hover", ".dark &", "&:has(> img)", "&:hover, &:focus", "& "]) {
			expect(stylesSubject(selector), selector).toBe(true);
		}
		for (const selector of ["& p", "& > *", ":is(& > *)", "&::before", "&:hover, & p", ".a"]) {
			expect(stylesSubject(selector), selector).toBe(false);
		}
	});

	it.each([
		["[&_p]", { selector: "& p" }],
		["[.dark_&]", { selector: ".dark &" }],
		["[>div]", { selector: "& >div" }],
		["[.active]", { selector: "&:is(.active)" }],
		['[[data-x="a&b"]]', { selector: '&:is([data-x="a&b"])' }],
		["[@media(width>=1px)]", { atRule: "@media(width>=1px)" }],
		["[@import_url(x)]", null],
		["[.a{]", null],
	])("reads the arbitrary variant %s once, for the cascade and ri() alike", (bracket, read) => {
		expect(readArbitraryVariant(bracket)).toEqual(read);
	});

	it("composes a nesting chain, and puts a state on each branch", () => {
		expect(nestedSelector([".card", ".title"])).toBe(".card .title");
		expect(nestedSelector(["h1, h2", "&:hover"])).toBe("h1:hover, h2:hover");
		expect(nestedSelector([".card", ".x &"])).toBe(".x .card");
		expect(nestedSelector(['[data-x="&"]', "a"])).toBe('[data-x="&"] a');
		expect(nestedSelector([])).toBe("");
		expect(withState(".card, .panel", ":hover")).toBe(".card:hover, .panel:hover");
	});
});

describe("a selector list", () => {
	it("do not split at an escaped paren's comma", () => {
		// An escaped `\(` is a character of the class name, not a group: counted
		// as one, it hid every later comma of the list.
		expect(splitSelectorList(".a\\(b, .c")).toEqual([".a\\(b", ".c"]);
		expect(applyVariantWrappers(".a\\(b, .c", [stateWrapper(":hover")])[0].selector).toBe(
			".a\\(b:hover, .c:hover",
		);
	});
});
