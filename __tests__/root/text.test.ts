/**
 * The root string helpers (src/text.ts) no other suite reads directly: words
 * listed as a sentence lists them, and a number to a count of decimals or held
 * to a range.
 */

import { describe, expect, it } from "vitest";
import { clamp, floorTo, proseList, roundTo } from "../../src/text.js";

describe("proseList", () => {
	it("lists words with commas and the last one joined by `and` or `or`", () => {
		expect(proseList([], "and")).toBe("");
		expect(proseList(["a"], "or")).toBe("a");
		expect(proseList(["a", "b"], "and")).toBe("a and b");
		expect(proseList(["a", "b", "c"], "or")).toBe("a, b or c");
	});
});

describe("roundTo and floorTo", () => {
	it("keep a count of decimals, to the nearest or down", () => {
		// The fraction-to-percent multiply leaks a float artifact rounding takes off.
		expect(0.55 * 100).not.toBe(55);
		expect(roundTo(0.55 * 100, 4)).toBe(55);
		expect(roundTo(0.12345, 3)).toBe(0.123);
		expect(roundTo(0.1235, 3)).toBe(0.124);
		expect(floorTo(0.12999, 4)).toBe(0.1299);
		expect(floorTo(0.1235, 3)).toBe(0.123);
	});
});

describe("clamp", () => {
	it("holds a number to its range", () => {
		expect(clamp(-1, 0, 100)).toBe(0);
		expect(clamp(50, 0, 100)).toBe(50);
		expect(clamp(101, 0, 100)).toBe(100);
	});
});
