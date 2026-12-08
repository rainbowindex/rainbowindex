/**
 * css/keywords.ts is the one list of the CSS-wide keywords, of colour functions
 * and of math functions, each in lower case, looked up after the one fold of a
 * keyword, `asciiLowercase` (src/chars.ts). The vocabulary's colour
 * predicate builds its arbitrary-value grammar from the colour functions: a function the
 * shadow grammar and `@color` know is one `ri()` reads as a colour too. The
 * shadow grammar takes its offset functions from the math functions, so a math
 * function that returns a length is one the shadow position count knows.
 * Where a value calls a math function is css/calls.ts' question, and its
 * suite's table (calls.test.ts).
 */

import { describe, expect, it } from "vitest";
import { asciiLowercase } from "../../src/chars.js";
import { COLOR_FUNCTIONS, isCSSWideKeyword, MATH_FUNCTIONS } from "../../src/css/keywords.js";
import { readDimension, readFontWeight } from "../../src/css/numbers.js";
import { addWhitespaceAroundMathOperators } from "../../src/vocabulary/math-operators.js";
import { arbitraryParts } from "../../src/vocabulary/arbitrary.js";
import { isColorValue } from "../../src/vocabulary/colors.js";
import { isValueOfType } from "../../src/vocabulary/value-types.js";

/** Whether `ri()` reads a class value as a colour. */
const colorValue = (value: string): boolean => isColorValue(value, arbitraryParts(value));

describe("COLOR_FUNCTIONS drives isColorValue", () => {
	it("reads every colour function as a colour, device-cmyk included", () => {
		for (const name of COLOR_FUNCTIONS) {
			expect(colorValue(`[${name}(0 0 0)]`), name).toBe(true);
			expect(colorValue(`[${name.toUpperCase()} (0 0 0)]`), `${name}, spaced`).toBe(true);
		}
		expect(COLOR_FUNCTIONS.has("device-cmyk")).toBe(true);
	});

	it("anchors each function to its paren, so color does not shadow color-mix", () => {
		expect(colorValue("[color-mix(in oklab, red, blue)]")).toBe(true);
		// A shadow that merely starts with a colour word is not a colour.
		expect(colorValue("[color-stop(1)]")).toBe(false);
		expect(colorValue("[0_0_2px_#fff]")).toBe(false);
	});
});

describe("MATH_FUNCTIONS is the one math list", () => {
	it("holds the comparison, stepped-value and trigonometric functions alike", () => {
		for (const name of ["calc", "min", "max", "clamp", "round", "mod", "rem", "sin", "atan2"]) {
			expect(MATH_FUNCTIONS, name).toContain(name);
		}
	});

	it("is the list the vocabulary reads, so a function one knows is one both know", () => {
		for (const name of MATH_FUNCTIONS) {
			// The type inference reads a call of it as a value of the family's type.
			expect(isValueOfType(`${name}(1px)`, ["length"]), name).toBe(true);
			// The operator spacer formats inside its parentheses.
			expect(addWhitespaceAroundMathOperators(`${name}(1px+2px)`), name).toBe(`${name}(1px + 2px)`);
		}
	});
});

/** The Kelvin sign, U+212A: `String#toLowerCase` folds it to `k`, and CSS does not. */
const KELVIN = "\u212a";

describe("a keyword compares as CSS does: folded ASCII case-insensitively", () => {
	it("lowers the ASCII capitals and nothing else", () => {
		expect(asciiLowercase("LINEAR")).toBe("linear");
		expect(asciiLowercase("Ease-In-Out")).toBe("ease-in-out");
		expect(asciiLowercase("linear")).toBe("linear");
		// Past ASCII nothing is folded, so a word stays the length it was.
		expect(asciiLowercase("\u0130NHERIT")).toBe("\u0130nherit");
		expect(asciiLowercase(`BAC${KELVIN}WARDS`)).toBe(`bac${KELVIN}wards`);
	});

	it("reads a word written with the Kelvin sign as no keyword", () => {
		// `bacKwards` with the Kelvin sign: `toLowerCase` made it `backwards`.
		expect(asciiLowercase(`bac${KELVIN}wards`)).not.toBe("backwards");
		expect(asciiLowercase("BACKWARDS")).toBe("backwards");
		expect(isCSSWideKeyword("INHERIT")).toBe(true);
		expect(isCSSWideKeyword("Revert-Layer")).toBe(true);
	});

	it("is the comparison the number readers make of a unit and a weight", () => {
		expect(readDimension("1.5REM")).toEqual({ value: 1.5, unit: "rem" });
		expect(readFontWeight("BOLD")).toBe(700);
	});
});
