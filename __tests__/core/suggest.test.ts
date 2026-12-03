/**
 * The typo suggestion every "Did you mean" reads (src/suggest.ts): the closest
 * candidate within an edit distance, where swapping two neighbours is one edit.
 */

import { describe, expect, it } from "vitest";
import { findClosest } from "../../src/suggest.js";

describe("findClosest", () => {
	it("suggests the closest candidate", () => {
		const candidates = ["flex", "block", "grid", "hidden", "relative"];
		expect(findClosest("fex", candidates)).toBe("flex");
		expect(findClosest("blok", candidates)).toBe("block");
	});

	it("suggests nothing when no candidate is close", () => {
		expect(findClosest("xyzabc", ["flex", "block", "grid"])).toBeNull();
	});

	it("holds to the distance it is given", () => {
		expect(findClosest("fle", ["flex"], 1)).toBe("flex");
		expect(findClosest("abc", ["flex"], 1)).toBeNull();
	});

	it("counts swapping two neighbours as one edit", () => {
		// Two edits under plain Levenshtein, which is past the threshold for a
		// word this short.
		expect(findClosest("felx", ["flex", "block", "grid"])).toBe("flex");
		expect(findClosest("grdi", ["flex", "block", "grid"])).toBe("grid");
	});

	it("reads a long input, and a short one after it", () => {
		// The rows it computes in are reused from call to call, so a long input
		// that grows them must leave them usable for the next.
		const target = `${"a".repeat(98)}yx`;
		expect(findClosest(`${"a".repeat(98)}xy`, [target])).toBe(target);
		expect(findClosest("fex", ["flex"])).toBe("flex");
	});
});
