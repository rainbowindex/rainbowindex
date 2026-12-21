/**
 * The variant resolver (cascade/variants.ts and the families under
 * cascade/variants/): one resolver answers a name with a wrapper — an `&`
 * template, with what it is as fields of its own — and the order it takes.
 * This file holds the wrapper model and the selector or at-rule each variant
 * writes; a variant nested in a `group-`/`peer-`/`not-`/`has-`/`in-` prefix is
 * variants-compound.test.ts's, the project's own `@custom` variants
 * custom-variants.test.ts's, and the dark strategies, which the preflight has
 * to agree with, dark-strategies.test.ts's.
 *
 * A class's selector is read off its compiled rule (`selectorOf`, helpers/engine/rules.ts).
 */

import { describe, expect, it } from "vitest";
import { resolveVariant, resolveVariantStack } from "../../src/cascade/variants.js";
import { FIXED_VARIANTS } from "../../src/cascade/variants/fixed.js";
import { printDeclaration } from "../../src/css/print.js";
import { relationalOf, wrapperSelector } from "../helpers/engine/cascade.js";
import { spacing } from "../helpers/fixtures/emitted.js";
import { rows } from "../helpers/kit/rows.js";
import { compileClasses, expectRefused, ruleShape, selectorOf } from "../helpers/engine/rules.js";
import { shippedDefaults, themeOf, withFixtures } from "../helpers/engine/theme.js";
import { writes } from "./writes.js";

const theme = shippedDefaults();

describe("a wrapper is a template, and says what it is", () => {
	it("writes every selector against `&`, the fixed ones included", () => {
		expect(resolveVariant("hover", theme)).toEqual({
			kind: "state",
			selector: "&:hover",
			state: ":hover",
		});
		expect(resolveVariant("before", theme)).toEqual({
			kind: "state",
			selector: "&::before",
			state: "::before",
		});
		expect(resolveVariant("details-content", theme)).toEqual({
			kind: "state",
			selector: "&::details-content",
			state: "::details-content",
		});
		expect(resolveVariant("*", theme)).toEqual({ kind: "selector", selector: ":is(& > *)" });
		expect(resolveVariant("[p]", theme)).toEqual({
			kind: "state",
			selector: "&:is(p)",
			state: ":is(p)",
		});
	});

	it("names the marker and the state of a group-/peer- test", () => {
		expect(relationalOf(resolveVariant("group-hover", theme))).toEqual({
			kind: "group",
			name: null,
			state: ":hover",
		});
		expect(relationalOf(resolveVariant("group-hover/item", theme))).toEqual({
			kind: "group",
			name: "item",
			state: ":hover",
		});
		expect(relationalOf(resolveVariant("peer-[.x]", theme))).toEqual({
			kind: "peer",
			name: null,
			state: ":is(.x)",
		});
		// A bracket that puts the marker somewhere other than the front has no one
		// state to move onto another marker.
		expect(wrapperSelector(resolveVariant("group-[.dark_&]", theme))).toBe(".dark .group &");
		expect(relationalOf(resolveVariant("group-[.dark_&]", theme))).toBeUndefined();
	});

	it("a `@custom` state with no `&` compounds as the state it names", () => {
		const custom = themeOf("@custom thing (.foo);");
		expect(wrapperSelector(resolveVariant("group-thing", custom))).toBe(".group.foo &");
		expect(wrapperSelector(resolveVariant("has-thing", custom))).toBe("&:has(.foo)");
	});

	it("is shared, frozen, for a fixed pseudo-class or element", () => {
		expect(resolveVariant("hover", theme)).toBe(resolveVariant("hover", theme));
		expect(resolveVariant("before", theme)).toBe(resolveVariant("before", theme));
		expect(Object.isFrozen(resolveVariant("hover", theme))).toBe(true);
	});

	it("is kept per theme object, a computed wrapper included", () => {
		const fixtures = withFixtures(["scales"]);
		const wrapper = resolveVariant("data-[state=open]", fixtures);
		expect(wrapper).not.toBeNull();
		expect(resolveVariant("data-[state=open]", fixtures)).toBe(wrapper);
		expect(resolveVariant("hoover", fixtures)).toBeNull();
		// Another theme object is another memo.
		expect(resolveVariant("data-[state=open]", { ...fixtures })).not.toBe(wrapper);
	});
});

describe("the selector or at-rule each variant writes", () => {
	writes({
		"a pseudo-class": [
			["target:flex", ":target"],
			["only-of-type:flex", ":only-of-type"],
			["read-only:flex", ":read-only"],
			["placeholder-shown:flex", ":placeholder-shown"],
			["autofill:flex", ":autofill"],
			["in-range:flex", ":in-range"],
			["user-valid:flex", ":user-valid"],
		],
		"a media query": [
			["light:flex", "@media (prefers-color-scheme: light)"],
			["contrast-more:flex", "@media (prefers-contrast: more)"],
			["contrast-less:flex", "@media (prefers-contrast: less)"],
			["forced-colors:flex", "@media (forced-colors: active)"],
			["inverted-colors:flex", "@media (inverted-colors: inverted)"],
			["pointer-fine:flex", "@media (pointer: fine)"],
			["any-pointer-coarse:flex", "@media (any-pointer: coarse)"],
			["noscript:flex", "@media (scripting: none)"],
		],
		"a special selector": [
			["rtl:flex", ':where(:dir(rtl), [dir="rtl"], [dir="rtl"] *)'],
			["ltr:flex", ':where(:dir(ltr), [dir="ltr"], [dir="ltr"] *)'],
			["open:flex", ":is([open], :popover-open, :open)"],
			["inert:flex", ":is([inert], [inert] *)"],
			["*:flex", ":is(.\\*\\:flex > *)"],
			["**:flex", ":is(.\\*\\*\\:flex *)"],
		],
		"a bracket or a suffix": [
			["peer-checked:flex", ".peer:checked ~ "],
			["peer-[:disabled]:flex", ".peer:is(:disabled) ~ "],
			["supports-[display:grid]:flex", "@supports (display:grid)"],
			["nth-[2n]:flex", ":nth-child(2n)"],
			["nth-last-[1]:flex", ":nth-last-child(1)"],
			["nth-of-type-[3]:flex", ":nth-of-type(3)"],
			["nth-last-of-type-[2]:flex", ":nth-last-of-type(2)"],
			["max-[40rem]:flex", "@media (width < 40rem)"],
			["in-[.parent]:flex", ":where(.parent) "],
		],
	});

	it("reads a fixed name before a prefix family", () => {
		// `in-range` is the one fixed name that also reads as `in-` + a variant.
		expect(wrapperSelector(resolveVariant("in-range", theme))).toBe("&:in-range");
	});

	// Every name the fixed table lists is answered by its own row — no prefix
	// family and no reading of the theme answers one first.
	describe("every fixed name", () => {
		rows(FIXED_VARIANTS, (name, { wrapper }) => {
			expect(resolveVariant(name, theme)).toEqual(wrapper);
		});
	});

	it("negates the states it names, and refuses a not- of a name it does not know", () => {
		const { css, rules } = compileClasses(["not-hover:p-4", "not-first:p-4", "not-[.foo]:p-4"]);
		expect(rules).toHaveLength(3);
		expect(css).toContain(":not(:hover)");
		expect(css).toContain(":not(:first-child)");
		expect(css).toContain(":not(.foo)");
		expectRefused("not-hoover:p-4");
	});

	it("compiles nothing for a bracket that would break out of the rule", () => {
		expectRefused("min-[1px;}]:flex");
		// A `)` the bracket never opened leaves the colon after `{color` at the
		// top level, so the variant the class grammar cuts there is malformed —
		// and reported as unknown, as every other one is.
		expectRefused("nth-[2n);x{color:red}]:flex");
	});
});

describe("an arbitrary variant", () => {
	const MT_4 = printDeclaration("margin-block-start", spacing("4"));
	it.each([
		// `&` stands for the class's own selector; `_` is the descendant space.
		["[&_p]:mt-4", [], ".\\[\\&_p\\]\\:mt-4 p", MT_4],
		["[&>*]:flex", [], ".\\[\\&\\>\\*\\]\\:flex>*", "display: flex;"],
		["[&:hover]:flex", [], ".\\[\\&\\:hover\\]\\:flex:hover", "display: flex;"],
		[
			"[@media(width>=123px)]:flex",
			["@media(width>=123px)"],
			".\\[\\@media\\(width\\>\\=123px\\)\\]\\:flex",
			"display: flex;",
		],
		[
			"[@supports(display:flex)]:grid",
			["@supports(display:flex)"],
			".\\[\\@supports\\(display\\:flex\\)\\]\\:grid",
			"display: grid;",
		],
		// With no `&`, the selector matches the element itself, not a descendant.
		["[p]:mt-4", [], ".\\[p\\]\\:mt-4:is(p)", MT_4],
		// A selector that opens with a combinator is relative to the element.
		["[>div]:flex", [], ".\\[\\>div\\]\\:flex >div", "display: flex;"],
	])("compiles %s", (cls, wrappers, selector, declaration) => {
		expect(ruleShape(cls)).toEqual({ wrappers, selector, declarations: [declaration] });
	});

	it.each(["[&{color:red}]:flex", "[@import_url(evil.css)]:flex"])(
		"refuses %s, which would write a rule of its own, with RI-1004",
		(cls) => {
			expectRefused(cls, ["RI-1004"]);
		},
	);
});

describe("a bracket's underscores", () => {
	it("are spaces in the selector, while the class keeps them as written", () => {
		expect(selectorOf("has-[.a_.b]:p-4")).toBe(".has-\\[\\.a_\\.b\\]\\:p-4:has(.a .b)");
	});

	it.each([
		["group-[.foo_.bar]", ".group:is(.foo .bar) &"],
		["peer-[.a_.b]", ".peer:is(.a .b) ~ &"],
		["in-[.a_.b]", ":where(.a .b) &"],
		["not-[.a_.b]", "&:not(.a .b)"],
		['aria-[label="hello_world"]', '&[aria-label="hello world"]'],
		// An escaped underscore stays one.
		["has-[.a\\_b]", "&:has(.a_b)"],
	])("decode in every bracket family: %s", (variant, selector) => {
		expect(wrapperSelector(resolveVariant(variant, theme))).toBe(selector);
	});
});

describe("an `&` that is text stays text", () => {
	it.each([
		// An `&` in a data-/aria- value is escaped: left bare it was invalid CSS.
		["data-[x=&]:flex", ".data-\\[x\\=\\&\\]\\:flex[data-x=\\&]"],
		["aria-[x=a&b]:flex", ".aria-\\[x\\=a\\&b\\]\\:flex[aria-x=a\\&b]"],
		// A value that is no identifier is quoted, or a browser drops the rule.
		["data-[level=2]:flex", '.data-\\[level\\=2\\]\\:flex[data-level="2"]'],
		["aria-[x=1.5]:flex", '.aria-\\[x\\=1\\.5\\]\\:flex[aria-x="1.5"]'],
		["data-[x^=2]:flex", '.data-\\[x\\^\\=2\\]\\:flex[data-x^="2"]'],
		// A hex escape at the value's end is part of the identifier.
		[String.raw`data-[x=\31]:flex`, String.raw`.data-\[x\=\\31\]\:flex[data-x=\31]`],
		["group-data-[level=2]:flex", '.group[data-level="2"] .group-data-\\[level\\=2\\]\\:flex'],
		// An identifier and a quoted value stay as written.
		["data-[size=large]:flex", ".data-\\[size\\=large\\]\\:flex[data-size=large]"],
		["data-[level='2']:flex", ".data-\\[level\\=\\'2\\'\\]\\:flex[data-level='2']"],
		// An `&` inside a quoted value is left alone.
		['data-[x="a&b"]:flex', '.data-\\[x\\=\\"a\\&b\\"\\]\\:flex[data-x="a&b"]'],
		["[&[data-x='&']]:flex", ".\\[\\&\\[data-x\\=\\'\\&\\'\\]\\]\\:flex[data-x='&']"],
	])("%s is %s", (cls, selector) => {
		expect(selectorOf(cls)).toBe(selector);
	});
});

describe("a variant stack", () => {
	it("reports its first unknown variant", () => {
		expect(resolveVariantStack(["hover", "hovr", "focs"], theme)).toEqual({
			ok: false,
			unknown: "hovr",
		});
	});
});
