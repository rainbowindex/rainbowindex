/**
 * The plain-Node helpers of `scripts/lib/`, against the engine's. A script that
 * runs without the type-stripping hook cannot load `src/text.ts`, so it holds a
 * twin (`scripts/lib/text.mjs`), and a twin only stays one if something compares
 * them. `hasRuleFor` is held to `escapeSelector` the same way: it is how the
 * bench, the examples and the engine's own tests ask whether a stylesheet holds
 * a rule.
 */

import { describe, expect, it } from "vitest";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { compareCodeUnits, escapeRegExp, globPattern } from "../../scripts/lib/text.mjs";
import { escapeSelector } from "../../src/css/escape.js";
import {
	compareCodeUnits as engineCompareCodeUnits,
	escapeRegExp as engineEscapeRegExp,
} from "../../src/text.js";

describe("the plain-Node text helpers", () => {
	const strings = ["", "a", "B", "a-b", "é", "😀", "￿", "10", "9", "a.b", "[x]", "$^{}"];

	it("order strings as the engine's comparator does", () => {
		for (const a of strings) {
			for (const b of strings) {
				expect(compareCodeUnits(a, b), `${a} against ${b}`).toBe(engineCompareCodeUnits(a, b));
			}
		}
	});

	it("escape a literal as the engine does", () => {
		for (const text of [...strings, ".*+?^$()|[]{}\\", "./dist/themes/*.css"]) {
			expect(escapeRegExp(text)).toBe(engineEscapeRegExp(text));
		}
	});

	it("read a glob's `*` as the pattern it is given, and the rest literally", () => {
		const pattern = new RegExp(`^${globPattern("./dist/*.css", "([^/]+)")}$`);
		expect(pattern.exec("./dist/a.css")?.[1]).toBe("a");
		expect(pattern.test("./dist/a/b.css")).toBe(false);
		expect(pattern.test("./distXa.css")).toBe(false);
	});
});

describe("whether a stylesheet holds a rule for a class", () => {
	const classes = [
		"flex",
		"w-1/2",
		"w-1.5",
		"2xl:flex",
		"-2xl",
		"-mt-2",
		"w-é",
		"content-['→']",
		"😀",
		"hover:w-[calc(1px+2px)]",
		"[&:hover]:flex",
		"data-[a=b]:flex",
		"@container",
		"a_b",
	];

	it("finds what the engine writes for it", () => {
		for (const name of classes) {
			expect(hasRuleFor(`.${escapeSelector(name)} { color: red; }`, name), name).toBe(true);
		}
	});

	it("takes no class for one its name is a prefix of", () => {
		for (const [name, longer] of [
			["w-4", "w-48"],
			["transform", "transform-gpu"],
			["w-é", "w-éa"],
			["w-é", "w-éé"],
		]) {
			expect(hasRuleFor(`.${escapeSelector(longer)} {}`, name), `${name} in ${longer}`).toBe(false);
		}
	});
});
