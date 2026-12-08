import { describe, expect, it } from "vitest";
import { expectAscending, expectInOrder } from "./order.js";

describe("expectInOrder", () => {
	it("holds for positions that ascend, and for needles found in the order listed", () => {
		expectInOrder([
			["a", 0],
			["b", 3],
			["c", 7],
		]);
		expectInOrder(".a {} .b {} @media {}", [".a", ".b", "@media"]);
	});

	it("fails on an item that is missing, by name, though -1 is before every position", () => {
		expect(() =>
			expectInOrder([
				["gone", -1],
				["b", 3],
			]),
		).toThrow(/not found/);
		expect(() => expectInOrder(".b {}", [".a", ".b"])).toThrow(/not in the text/);
	});

	it("fails on an inversion", () => {
		expect(() => expectInOrder(".b {} .a {}", [".a", ".b"])).toThrow(/out of order/);
	});
});

describe("expectAscending", () => {
	it("holds for items each strictly before the next, and names the first pair that is not", () => {
		expectAscending([1, 2, 3], (a, b) => a - b);
		expect(() => expectAscending([1, 3, 3], (a, b) => a - b)).toThrow(/3 is not before 3/);
	});
});
