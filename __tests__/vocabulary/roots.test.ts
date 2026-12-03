/**
 * Where a root ends, and which roots a sign negates (vocabulary/roots.ts). The
 * list of roots is generated from the registration rows (utilities/roots/,
 * whose test is utilities/roots.test.ts); these are the readers the parser,
 * the dispatch and `ri()` all cut a class name with.
 */

import { describe, expect, test } from "vitest";
import {
	acceptsNegative,
	firstSegment,
	longestRoot,
	negates,
	valueAfter,
} from "../../src/vocabulary/roots.js";

describe("where a root ends", () => {
	test.each([
		["border-t-2", "border-t"],
		["ring-offset-2", "ring-offset"],
		["bg-linear-to-r", "bg-linear-to"],
		["mask-t-from-50%", "mask-t-from"],
		["text-shadow", "text-shadow"],
		["shadow/20", "shadow"],
		["gap-x/20", "gap-x"],
		["inset-shadow-sm", "inset-shadow"],
		["items-center", null],
		["flexible", null],
	])("%s is under %s", (name, root) => {
		expect(longestRoot(name)).toBe(root);
	});

	test("the parser's split asks for a root a value follows", () => {
		// `mask-linear-from` is a root of its own, but `mask-linear-from` written
		// alone is the `mask-linear` root with the value `from`.
		expect(longestRoot("mask-linear-from")).toBe("mask-linear-from");
		expect(longestRoot("mask-linear-from", true)).toBe("mask-linear");
		expect(longestRoot("mask-linear-from-50%", true)).toBe("mask-linear-from");
	});

	test("the value is what follows the root", () => {
		expect(valueAfter("border-t-2", "border-t")).toBe("2");
		expect(valueAfter("border-t", "border-t")).toBe("");
		expect(valueAfter("shadow/20", "shadow")).toBe("/20");
		expect(firstSegment("inset-shadow-sm")).toBe("inset");
		expect(firstSegment("shadow/20")).toBe("shadow");
	});
});

describe("the sign", () => {
	test("is the root's to admit, as its row says, and a fluid root's as its base's", () => {
		expect(negates("mt")).toBe(true);
		expect(negates("m-fluid")).toBe(true);
		expect(negates("p-fluid")).toBe(false);
		expect(negates("w")).toBe(false);
		expect(acceptsNegative("mt-4")).toBe(true);
		expect(acceptsNegative("translate-x-4")).toBe(true);
		expect(acceptsNegative("w-4")).toBe(false);
		expect(acceptsNegative("flex")).toBe(false);
	});
});
