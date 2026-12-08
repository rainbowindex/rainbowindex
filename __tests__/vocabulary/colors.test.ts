/**
 * The vocabulary's colour readers (vocabulary/colors.ts): the cut of a colour
 * name into its palette and stop, and the colour predicate on a class value —
 * a palette's stop when it is any name `@color` accepts, then a stop the ramp
 * has.
 */

import { describe, expect, it } from "vitest";
import { arbitraryParts } from "../../src/vocabulary/arbitrary.js";
import { isColorValue, SPECIAL_COLOR_NAMES, splitColorStop } from "../../src/vocabulary/colors.js";

/** Whether `ri()` reads a class value as a colour. */
const colorValue = (value: string): boolean => isColorValue(value, arbitraryParts(value));

describe("splitColorStop", () => {
	it("reads a stop from 1 to 999", () => {
		expect(splitColorStop("grey-1")).toEqual(["grey", 1]);
		expect(splitColorStop("grey-276")).toEqual(["grey", 276]);
		expect(splitColorStop("grey-999")).toEqual(["grey", 999]);
		expect(splitColorStop("card-2x-100")).toEqual(["card-2x", 100]);
	});

	it("reads no stop from 0, 1000, a leading zero or a name with no number", () => {
		// The poles are paper and ink, and a stop is written without a leading
		// zero, as the class grammar reads it.
		for (const name of [
			"grey-0",
			"grey-1000",
			"grey-0450",
			"grey-5e2",
			"grey-50.5",
			"grey",
			"-500",
			// The palette is a CSS name, what `@color` admits as a key.
			"a.b-500",
		]) {
			expect(splitColorStop(name)).toBeNull();
		}
	});
});

describe("a builtin colour name", () => {
	it.each([...SPECIAL_COLOR_NAMES])("reads %s as a colour, with an alpha or without", (name) => {
		expect(colorValue(name)).toBe(true);
		expect(colorValue(`${name}/50`)).toBe(true);
	});
});

describe("a palette stop", () => {
	it.each(["red-500", "café-500", "brand_2-600", "card-2x-100"])(
		"splits %s, whatever CSS name the palette has, from its stop",
		(value) => {
			expect(colorValue(value)).toBe(true);
		},
	);

	it.each(["café", "red-0", "red-5000"])("needs a stop the ramp has: %s is none", (value) => {
		expect(colorValue(value)).toBe(false);
	});
});

describe("an arbitrary CSS colour name", () => {
	it.each(["[red]", "[RebeccaPurple]", "[CANVASTEXT]"])(
		"reads %s as a colour, ASCII case-insensitively as CSS does",
		(value) => {
			expect(colorValue(value)).toBe(true);
		},
	);

	it("folds no capital past ASCII: `black` with a Kelvin sign is no colour", () => {
		// `String#toLowerCase` folds U+212A to `k`, so this once read as `black`.
		expect(colorValue("[blacK]")).toBe(false);
	});
});
