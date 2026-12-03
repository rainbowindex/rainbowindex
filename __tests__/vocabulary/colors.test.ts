/**
 * The vocabulary's colour predicate (vocabulary/colors.ts) on a palette stop:
 * a class value is a palette's stop when it is any name `@color` accepts, then
 * a stop the ramp has.
 */

import { describe, expect, it } from "vitest";
import { arbitraryParts } from "../../src/vocabulary/arbitrary.js";
import { isColorValue } from "../../src/vocabulary/colors.js";

/** Whether `ri()` reads a class value as a colour. */
const colorValue = (value: string): boolean => isColorValue(value, arbitraryParts(value));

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
