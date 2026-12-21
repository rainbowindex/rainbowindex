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
import { negativeSpacing, spacing } from "../helpers/fixtures/emitted.js";
import { declsOf } from "../helpers/engine/resolve.js";
import { themeOf } from "../helpers/engine/theme.js";

describe("spacingLookup", () => {
	test.each([
		["4", spacing("4")],
		// An underscore is the decimal point a class name can carry.
		["1_5", spacing("1.5")],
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
		["4", negativeSpacing("4")],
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
		["calc", "var(--x)", "calc(var(--x) * -1)"],
		["prefix", "100%", "-100%"],
		// A number written as one is negated as a number: zero stays zero.
		["value", "0.5", "-0.5"],
		["value", "0", "0"],
		["spacing", spacing("4"), negativeSpacing("4")],
		["refuse", "auto", null],
	] as const)("writes a %s form %s under a `-` as %s", (form, css, expected) => {
		expect(signed({ css, form: form as SignForm }, true)).toBe(expected);
		expect(signed({ css, form: form as SignForm }, false)).toBe(css);
	});
});

describe("negated", () => {
	it("multiplies, because a calc() cannot take a leading minus", () => {
		expect(negated("var(--x)")).toBe("calc(var(--x) * -1)");
		expect(negated("calc(7 / 9 * 100%)")).toBe("calc(calc(7 / 9 * 100%) * -1)");
	});
});

describe("a fluid step on the spacing base", () => {
	// A step is a multiple of the base. Read as a rem number, a `4px` base
	// ramped in `4rem` steps, so a base in any unit but rem is CSS arithmetic
	// on `--spacing` instead, right in the unit it is written in.
	it.each(["4px", "0.5em", "1%"])("reads a %s base in its own unit", (base) => {
		const theme = themeOf(`@spacing { base: ${base}; }\n@fluid { min: 20rem; max: 80rem; }`);
		const padding = declsOf("p-fluid-4", theme)?.padding ?? "";
		expect(padding).toContain(spacing("4"));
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
