import { describe, expect, it } from "vitest";
import { occurrences } from "./text.js";

describe("occurrences", () => {
	const css = "@keyframes a {}\n@keyframes b {}\n.c { animation: a; }";

	it("counts a literal needle, none as 0", () => {
		expect(occurrences(css, "@keyframes ")).toBe(2);
		expect(occurrences(css, "@charset")).toBe(0);
		expect(occurrences("aaaa", "aa")).toBe(2);
	});

	it("counts every match of a pattern, global or not", () => {
		expect(occurrences(css, /^@keyframes /m)).toBe(2);
		expect(occurrences(css, /^@keyframes /gm)).toBe(2);
		expect(occurrences(css, /^\.c/)).toBe(0);
	});
});
