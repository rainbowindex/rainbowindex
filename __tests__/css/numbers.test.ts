/**
 * The number grammar (src/css/numbers.ts): CSS Syntax's `<number>`, the units
 * that follow one, and the readers built on them. What each surface takes is
 * number-spellings.test.ts's.
 */

import { describe, expect, it } from "vitest";
import {
	LENGTH_UNITS,
	numberOf,
	readAngleDegrees,
	readDimension,
	readFontWeight,
	readNumber,
	startsWithNumber,
} from "../../src/css/numbers.js";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { readFaceWeight } from "../../src/fonts/face-grammar.js";
import { codesOf } from "../helpers/diagnostics.js";

describe("readNumber", () => {
	it.each([
		["5", 5],
		["-.5", -0.5],
		["+1.5", 1.5],
		["1e3", 1000],
		["2.5E-1", 0.25],
	])("reads %s", (text, value) => {
		expect(readNumber(text)).toBe(value);
	});

	// `1.` is a number and a delimiter to CSS; the rest are what `Number()`
	// alone would have taken.
	it.each(["1.", "1.e2", "", " 1", "0x10", "Infinity", "1_000", "e2", "."])(
		"refuses %j",
		(text) => {
			expect(readNumber(text)).toBeNull();
		},
	);
});

describe("readDimension", () => {
	it("reads the number and the unit, lower-cased as CSS compares it", () => {
		expect(readDimension("1.5REM")).toEqual({ value: 1.5, unit: "rem" });
		expect(readDimension("-2e1px", LENGTH_UNITS)).toEqual({ value: -20, unit: "px" });
		expect(readDimension("50%")).toEqual({ value: 50, unit: "%" });
	});

	it("reads an exponent as the number's, not as the unit's", () => {
		expect(readDimension("1em")).toEqual({ value: 1, unit: "em" });
		expect(readDimension("1e1em")).toEqual({ value: 10, unit: "em" });
	});

	it("refuses a bare number, a space before the unit, and a unit the caller does not take", () => {
		expect(readDimension("5")).toBeNull();
		expect(readDimension("5 px")).toBeNull();
		expect(readDimension("5deg", LENGTH_UNITS)).toBeNull();
	});
});

describe("readAngleDegrees", () => {
	it.each([
		["90deg", 90],
		["100grad", 90],
		["0.25turn", 90],
		["1RAD", 180 / Math.PI],
	])("reads %s", (text, degrees) => {
		expect(readAngleDegrees(text)).toBeCloseTo(degrees);
	});

	it("refuses a number without an angle unit", () => {
		expect(readAngleDegrees("90")).toBeNull();
		expect(readAngleDegrees("90px")).toBeNull();
	});
});

describe("numberOf and startsWithNumber", () => {
	it("reads a value's number, its unit set aside", () => {
		expect(["0.02", "0.02deg", "0.25rem", "var(--x)", "1."].map(numberOf)).toEqual([
			0.02,
			0.02,
			0.25,
			null,
			null,
		]);
	});

	it("tells a token that opens with a number", () => {
		expect(["+5px", "-.5em", "1e3", "red", "-webkit-x", ".x"].map(startsWithNumber)).toEqual([
			true,
			true,
			true,
			false,
			false,
			false,
		]);
	});
});

describe("readFontWeight", () => {
	it("reads a number from 1 to 1000, normal and bold", () => {
		expect(["1", "450.5", "1000", "normal", "bold"].map(readFontWeight)).toEqual([
			1, 450.5, 1000, 400, 700,
		]);
	});

	it("reads a keyword ASCII case-insensitively, as CSS compares one", () => {
		expect(["BOLD", "Normal"].map(readFontWeight)).toEqual([700, 400]);
	});

	it("refuses what no font-weight is", () => {
		expect(["0", "1001", "-400", "400abc", "0x10", "heavy", ""].map(readFontWeight)).toEqual(
			Array(7).fill(null),
		);
	});

	it("is what a @weight value takes, and RI-1021 is everything else", () => {
		const codes = (value: string) => codesOf(analyzeProjectCSS(`@weight { x: ${value}; }`));
		expect(codes("bold")).toEqual([]);
		expect(codes("450.5")).toEqual([]);
		// `parseInt` read these as 400 and 2000.
		expect(codes("400abc")).toEqual(["RI-1021"]);
		expect(codes("2000")).toEqual(["RI-1021"]);
	});

	it("is what a face's weight takes, `0x10` no longer read as 16", () => {
		expect(readFaceWeight("400, bold, 0x10")?.spans).toEqual([
			{ min: 400, max: 400 },
			{ min: 700, max: 700 },
		]);
	});
});
