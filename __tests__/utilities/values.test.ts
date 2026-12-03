/**
 * utilities/values.ts — the value grammar the families share: a step of the
 * spacing scale, a negated value and a fraction, each read unsigned, and the
 * one place the sign is applied to what a step read.
 */

import { describe, expect, it, test } from "vitest";
import {
	fractionValue,
	negated,
	type SignForm,
	signed,
	spacingLookup,
} from "../../src/utilities/values.js";
import { fluidRamp } from "../helpers/emitted.js";
import { declsOf } from "../helpers/resolve.js";
import { themeOf } from "../helpers/theme.js";

describe("spacingLookup", () => {
	test.each([
		["4", "calc(4 * var(--spacing))"],
		// An underscore is the decimal point a class name can carry.
		["1_5", "calc(1.5 * var(--spacing))"],
		["0", "0px"],
		// A decimal number only: no hex, no exponent, no Infinity, and no sign —
		// a negative is the family's to apply, not the scale's.
		["0x1F", null],
		["1e3", null],
		["Infinity", null],
		["-4", null],
	])("reads %s as %s", (value, expected) => {
		expect(spacingLookup(value)?.css ?? null).toBe(expected);
	});

	test.each([
		["4", "calc(4 * var(--spacing) * -1)"],
		// Zero is `0px` whatever multiplies it, and `px` takes a leading minus.
		["0", "0px"],
		["px", "-1px"],
	])("signs %s as %s", (value, expected) => {
		const step = spacingLookup(value);
		expect(step === null ? null : signed(step, true)).toBe(expected);
	});
});

describe("signed", () => {
	test.each([
		["calc", "var(--x)", undefined, "calc(var(--x) * -1)"],
		["number", "10", "sign", "-10"],
		["number", "2px", "calc", "calc(2px * -1)"],
		// With no rule, a number is multiplied, as a ladder that does not say reads it.
		["number", "2px", undefined, "calc(2px * -1)"],
		["prefix", "100%", undefined, "-100%"],
		// A number written as one is negated as a number: zero stays zero.
		["value", "0.5", undefined, "-0.5"],
		["value", "0", undefined, "0"],
		["spacing", "calc(4 * var(--spacing))", undefined, "calc(4 * var(--spacing) * -1)"],
		["refuse", "auto", undefined, null],
	] as const)("writes a %s form %s under a `-` (rule %s) as %s", (form, css, rule, expected) => {
		expect(signed({ css, form: form as SignForm }, true, rule)).toBe(expected);
		expect(signed({ css, form: form as SignForm }, false, rule)).toBe(css);
	});
});

describe("negated", () => {
	it("multiplies, because a calc() cannot take a leading minus", () => {
		expect(negated("var(--x)")).toBe("calc(var(--x) * -1)");
		expect(negated("calc(7 / 9 * 100%)")).toBe("calc(calc(7 / 9 * 100%) * -1)");
	});

	// The fluid arbitrary forms ramp only across a range the theme states.
	const ranged = themeOf("@fluid { min: 20rem; max: 80rem; }");

	test.each([
		["-tracking-[0.1em]", "letter-spacing", "calc(0.1em * -1)"],
		["-rotate-[10deg]", "rotate", "calc(10deg * -1)"],
		["-hue-rotate-[10deg]", "--ri-hue-rotate", "hue-rotate(calc(10deg * -1))"],
		["-mask-linear-45", "--ri-mask-linear-position", "calc(45deg * -1)"],
		["-outline-offset-[3px]", "outline-offset", "calc(3px * -1)"],
		["-scale-50", "--ri-scale-x", "calc(50% * -1)"],
		["-translate-x-[3px]", "--ri-translate-x", "calc(3px * -1)"],
		[
			"-m-fluid-[10px]",
			"margin",
			`calc(clamp(10px, ${fluidRamp("spacing", "vw", "10px", "calc(10px * 1)")}, calc(10px * 2)) * -1)`,
		],
	])("%s writes %s: %s", (cls, property, expected) => {
		expect(declsOf(cls, ranged)?.[property]).toBe(expected);
	});
});

describe("a fluid step on the spacing base", () => {
	// A step is a multiple of the base. Read as a rem number, a `4px` base
	// ramped in `4rem` steps, so a base in any unit but rem is CSS arithmetic
	// on `--spacing` instead, right in the unit it is written in.
	it.each(["4px", "0.5em", "1%"])("reads a %s base in its own unit", (base) => {
		const theme = themeOf(`@spacing { base: ${base}; }\n@fluid { min: 20rem; max: 80rem; }`);
		const padding = declsOf("p-fluid-4", theme)?.padding ?? "";
		expect(padding).toContain("calc(4 * var(--spacing))");
		expect(padding).not.toMatch(/\d+(?:\.\d+)?rem\b(?! \*)/);
	});

	it("keeps exact rem lengths on a rem base", () => {
		const theme = themeOf("@spacing { base: 0.25rem; }\n@fluid { min: 20rem; max: 80rem; }");
		expect(declsOf("p-fluid-4", theme)?.padding).toMatch(/^clamp\(1rem, /);
	});
});

describe("fractionValue", () => {
	test.each([
		["1/2", false, "50%"],
		["1/2", true, "-50%"],
		["7/9", false, "calc(7 / 9 * 100%)"],
		["7/9", true, "calc(calc(7 / 9 * 100%) * -1)"],
		// Integers over a non-zero integer only.
		["1.5/3", false, null],
		["1/0", false, null],
	] as const)("reads %s (negative: %s) as %s", (name, negative, expected) => {
		const fraction = fractionValue(name);
		expect(fraction === null ? null : signed(fraction, negative)).toBe(expected);
	});
});
