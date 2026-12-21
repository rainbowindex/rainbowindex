/**
 * How an opacity is read (src/css/alpha.ts): as a percentage clamped to
 * [0, 100], a bare value up to 1 a fraction, or as text for the browser to
 * resolve. Two spellings, by where the alpha is written: a class name's bare
 * `/modifier` and a `@color` value's `/alpha` take `parseAlphaPercent`; CSS
 * text — a bracketed modifier and `--alpha()` — takes `readAlpha`, CSS's own
 * number. Which spellings each surface takes as a number is
 * css/number-spellings.test.ts' table; the values they read are pinned here,
 * at the readers and at the surfaces built on them.
 */

import { describe, expect, it } from "vitest";
import { parseAlphaPercent, readAlpha } from "../../src/css/alpha.js";
import { mixColorAlpha } from "../../src/theme/color/color-mix.js";
import { readAlphaModifier } from "../../src/utilities/modifier.js";
import { functionValue } from "../helpers/engine/functions.js";
import { themeOf } from "../helpers/engine/theme.js";

const THEME = themeOf("@color { red: 0.2 20; }");

describe("readAlpha, an alpha written as CSS text", () => {
	it.each([
		["", null],
		["50", 50],
		[".5", 50],
		["0.50", 50],
		["12.5%", 12.5],
		["200%", 100],
		["50x", "50x"],
		["var(--o)", "var(--o)"],
		["-0.5", 0],
		["+.5", 50],
		["5e1", 50],
		["1E-1", 10],
	] as const)("reads %j as %j", (text, alpha) => {
		expect(readAlpha(text)).toBe(alpha);
	});
});

describe("parseAlphaPercent, an alpha spelled in a class name", () => {
	it.each([
		["50", 50],
		[".5", 50],
		["0.50", 50],
		["12.5%", 12.5],
		["150", 100],
		["1.", 100],
		["50x", null],
		["", null],
	] as const)("reads %j as %j", (text, alpha) => {
		expect(parseAlphaPercent(text)).toBe(alpha);
	});
});

describe("the surfaces that read an alpha", () => {
	it("leave `50x` to the browser where they read CSS text, and name no alpha with it in a class", () => {
		// The utility path: a bracketed modifier that is not a number is CSS for
		// the browser, and a bare one names no alpha, so the class emits nothing.
		expect(readAlphaModifier("[50x]", THEME)).toBe("50x");
		expect(readAlphaModifier("50x", THEME)).toBeNull();
		// `--alpha()` has to leave a value, so it takes the bracket's reading.
		expect(functionValue("--alpha(red / 50x)", THEME)).toBe(
			"color-mix(in oklab, red 50x, transparent)",
		);
	});

	it("clamp and scale a CSS number inside brackets and in `--alpha()` as a browser would", () => {
		expect(readAlphaModifier("[-0.5]", THEME)).toBe(0);
		expect(readAlphaModifier("[5e1]", THEME)).toBe(50);
		expect(functionValue("--alpha(red / -0.5)", THEME)).toBe(
			"color-mix(in oklab, red 0%, transparent)",
		);
	});

	it("read a `@color` value's own `/alpha` as a class's", () => {
		const { colors } = themeOf("@color { soft: #ff0000/.5; half: #ff0000/0.50; }");
		expect(colors.soft).toEqual({
			type: "explicit",
			value: "color-mix(in oklab, #ff0000 50%, transparent)",
		});
		expect(colors.half).toEqual(colors.soft);
	});

	it("leave the mix its implicit 50/50 for no alpha at all", () => {
		expect(mixColorAlpha("red", readAlpha(""))).toBe("color-mix(in oklab, red, transparent)");
	});
});
