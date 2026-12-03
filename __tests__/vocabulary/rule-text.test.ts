/**
 * What a class's text may be written into a rule as (vocabulary/rule-text.ts):
 * the value a declaration takes is the text the refusal read, decoded, so no
 * spelling reaches a declaration past it.
 */

import { describe, expect, test } from "vitest";
import { plainSelectorText } from "../../src/vocabulary/selector-text.js";
import { riFor } from "../helpers/merge.js";
import { emitted } from "../helpers/rows.js";
import { compileClasses } from "../helpers/rules.js";
import { defaultTheme, themeOf } from "../helpers/theme.js";

describe("a shorthand the parser refused", () => {
	test.each([
		"from-(length:a;color:red)",
		"from-(length:calc(1px)",
		"to-(length:1px)",
		"via-(length:--x}a{color:red)",
		"mask-t-from-(length:a;b)",
		"mask-l-from-(--x;color:red)",
		"mask-l-from-(foo)",
	])("%s writes nothing", (cls) => {
		expect(compileClasses([cls]).rules).toEqual([]);
	});

	test.each([
		["p-(--x,calc(1px))", "padding: var(--x,calc(1px));"],
		["bg-(--x,rgb(0_0_0))", "background-color: var(--x,rgb(0 0 0));"],
		["from-(length:--x,calc(1px))", "--ri-gradient-from-position: var(--x,calc(1px));"],
		["mask-l-from-(--x,calc(1px))", "--ri-mask-left-from-position: var(--x,calc(1px));"],
	])("%s keeps a fallback that holds a call, on every family", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});
});

describe("a vector spelled through what decoding turns into a space", () => {
	test.each([
		"w-[expression_(alert(1))]",
		"bg-[url(_javascript:alert(1))]",
		"bg-[url('_javascript:alert(1)')]",
		"bg-[url(_data:text/html,x)]",
		"[background:-moz-binding_:url(evil)]",
	])("%s is refused, and says so", (cls) => {
		expect(compileClasses([cls])).toMatchObject({ rules: [], codes: ["RI-1002"] });
	});
});

describe("a vector a strip would re-form", () => {
	test.each(["[width:expexpression(ression(1)]", "w-[expexpexpression(ression(ression(1)]"])(
		"%s is refused",
		(cls) => {
			expect(compileClasses([cls]).rules).toEqual([]);
		},
	);
});

describe("an escape inside a string", () => {
	test.each([
		["before:content-['\\f101']", "content: '\\f101';"],
		["content-['\\2014']", "content: '\\2014';"],
		["[content:'\\f101']", "content: '\\f101';"],
	])("%s is written as authored", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});

	test("that spells a vector in a url is still refused", () => {
		expect(compileClasses(["bg-[url('java\\73_cript:alert(1)')]"]).rules).toEqual([]);
		// `\73c` is one escape, U+073C, so CSS reads no scheme in this one.
		expect(emitted("bg-[url(java\\73cript:alert(1))]")).toEqual([
			["background-image", "url(java\\73cript:alert(1))"],
		]);
	});
});

describe("a string that spells a vector's name", () => {
	test.each([
		["content-['expression(1)']", "'expression(1)'"],
		["content-['-moz-binding:x']", "'-moz-binding:x'"],
	])("%s is text", (cls, value) => {
		expect(emitted(cls)).toEqual([["content", value]]);
	});
});

describe("the engine and ri() read one image test", () => {
	const ri = riFor(defaultTheme());

	test.each(["bg-[url_(a)]", "bg-[linear-gradient_(red,blue)]"])(
		"%s is the colour to both, as neither reads a decoded copy",
		(cls) => {
			expect(emitted(cls)?.[0]?.[0]).toBe("background-color");
			expect(ri(`bg-red-500 ${cls}`)).toBe(cls);
		},
	);
});

describe("a functional custom utility's suffix", () => {
	const glow = themeOf("@utility glow-* { gap: var(--value); }");

	test.each(["glow-[rgb(0]", "glow-rgb(0", "glow-(", "glow-'x", "glow-@import", "glow-a；b"])(
		"%s writes nothing",
		(cls) => {
			expect(compileClasses([cls], glow).rules).toEqual([]);
		},
	);

	test.each([
		["glow-4", "gap: 4;"],
		["glow-[2px_4px]", "gap: 2px 4px;"],
	])("%s is the value", (cls, declaration) => {
		expect(compileClasses([cls], glow).css).toContain(declaration);
	});
});

describe("selector text", () => {
	test.each(["a；b", "a｛b", "a｝b"])("refuses %j, the form NFKC folds into structure", (text) => {
		expect(plainSelectorText(text, 100)).toBeNull();
	});
});

describe("a bracket with no dash before it", () => {
	test.each(["p[13px]", "w[1px]", "bg[red]"])("%s is no class", (cls) => {
		expect(compileClasses([cls]).rules).toEqual([]);
	});

	test("a lone bracket still reports what it is", () => {
		expect(compileClasses(["[13px]"])).toMatchObject({ rules: [], codes: ["RI-1002"] });
		expect(compileClasses(["[a-b]"])).toMatchObject({ rules: [], codes: [] });
		expect(compileClasses(["[1:2]"])).toMatchObject({ rules: [], codes: ["RI-1002"] });
	});
});
