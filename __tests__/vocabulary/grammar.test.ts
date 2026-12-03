/**
 * The class-name grammar (vocabulary/grammar.ts): its splits, each read the
 * one way the parser, the cascade and `ri()` read it — a class's merge-facing
 * readings are merge/grammar.test.ts's, its parts class-parts.test.ts's, and
 * the walk under them class-walk.test.ts's.
 *
 * One bracket grammar. The parser's arbitrary value, the arbitrary property, a
 * variant's bracket and the value's own delimiter check all read a bracket
 * through it, so `content-['\]']` reads the same at every entry point: an
 * escape ends where css/escape.ts' `escapeEnd` says, and a closed quoted span
 * is skipped whole.
 */

import { describe, expect, it } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { bracketText } from "../../src/vocabulary/rule-text.js";
import {
	endOfBracket,
	findVariantColon,
	forEachVariant,
	modifierIndex,
	splitModifier,
} from "../../src/vocabulary/grammar.js";
import { codesOf, withCode } from "../helpers/diagnostics.js";
import { compileClasses } from "../helpers/rules.js";

describe("one bracket grammar", () => {
	it("reads an escaped `]` as content through every entry point", () => {
		// The parser's arbitrary value.
		expect(parseUtility(String.raw`content-['\]']`)).toMatchObject({
			utility: "content",
			value: String.raw`['\]']`,
		});
		// The arbitrary property's value.
		expect(parseUtility(String.raw`[content:'\]']`).arbitraryProperty).toEqual({
			property: "content",
			value: String.raw`'\]'`,
		});
		// A variant's bracket, escaped outside a quote.
		expect(parseUtility(String.raw`has-[\]]:flex`)).toMatchObject({
			variants: [String.raw`has-[\]]`],
			utility: "flex",
		});
		// The matcher itself, and the value's delimiter check.
		expect(endOfBracket(String.raw`a[\]]b`, 1)).toBe(4);
		expect(bracketText(String.raw`['\]']`)).toBe(String.raw`'\]'`);
	});

	it("balances delimiters past a closed quote, and not past an open one", () => {
		expect(bracketText("['(']")).toBe("'('");
		expect(bracketText("['(]")).toBeNull();
		expect(bracketText("[(]")).toBeNull();
		expect(bracketText("[calc(1px+(2px))]")).toBe("calc(1px + (2px))");
		expect(bracketText("[rgb(0_0_0]")).toBeNull();
	});

	it("finds the property colon outside brackets and quotes", () => {
		expect(parseUtility("[content:'a:b']").arbitraryProperty).toEqual({
			property: "content",
			value: "'a:b'",
		});
		expect(parseUtility("[--x:calc(1:2)]").arbitraryProperty).toEqual({
			property: "--x",
			value: "calc(1:2)",
		});
	});
});

describe("the bracket matcher", () => {
	it("counts brackets alone, and reads quotes and escapes as the scan does", () => {
		expect(endOfBracket("[a[b]c]d", 0)).toBe(6);
		expect(endOfBracket(`['a]'b]`, 0)).toBe(6);
		expect(endOfBracket(String.raw`[a\]b]`, 0)).toBe(5);
		// A paren is not a bracket: the value reader refuses what this one holds.
		expect(endOfBracket("[calc(1px]", 0)).toBe(9);
		expect(endOfBracket("[a[b]", 0)).toBe(-1);
	});
});

describe("the modifier split", () => {
	it("is the first slash outside brackets and parens", () => {
		expect(modifierIndex("red-500/50")).toBe(7);
		expect(modifierIndex("[3px]/7")).toBe(5);
		expect(modifierIndex("[var(--x)]/[50%]")).toBe(10);
		expect(modifierIndex("[url(a/b)]")).toBe(-1);
		expect(modifierIndex("a/b/c")).toBe(1);
	});

	it("names no modifier when either side would be empty", () => {
		expect(splitModifier("red-500/50")).toEqual({ base: "red-500", modifier: "50" });
		expect(splitModifier("/50")).toEqual({ base: "/50", modifier: null });
		expect(splitModifier("red-500/")).toEqual({ base: "red-500/", modifier: null });
		expect(splitModifier("red-500")).toEqual({ base: "red-500", modifier: null });
	});
});

describe("the variant split", () => {
	it("finds the colon the parser splits at", () => {
		expect(findVariantColon("hover:p-4")).toBe(5);
		expect(findVariantColon("data-[state=open]:p-4")).toBe(17);
		expect(findVariantColon("content-['a:b']")).toBe(-1);
		expect(findVariantColon("p-4")).toBe(-1);
	});

	it("ends at the last variant, reading quotes inside brackets", () => {
		expect(forEachVariant("sm:hover:p-4")).toBe(8);
		expect(forEachVariant("p-4")).toBe(-1);
		expect(forEachVariant("hover:content-['a]:b']")).toBe(5);
		expect(forEachVariant("group-[&[href^='/x']]:p-4")).toBe(21);
	});

	it("reads the variant that starts where it is told, in the class's own offsets", () => {
		expect(findVariantColon("sm:hover:p-4", 3)).toBe(8);
		expect(findVariantColon("sm:hover:p-4", 9)).toBe(-1);
		const spans: Array<[number, number]> = [];
		expect(forEachVariant("sm:[&_p]:p-4", (start, colon) => spans.push([start, colon]))).toBe(8);
		expect(spans).toEqual([
			[0, 2],
			[3, 8],
		]);
	});

	// One depth rule (walkClass): a stray closer leaves the depth at 0
	// rather than below it, so the colon after it is at the top level and the
	// text before it is a variant, whatever it spells. An arbitrary variant is
	// one bracket closed at its end, so these are malformed ones, which the
	// cascade refuses and reports.
	it("judges the text before a stray closer as a variant", () => {
		expect(parseUtility("[x]]:p-4").variants).toEqual(["[x]]"]);
		expect(parseUtility("[a]b[c]:p-4").variants).toEqual(["[a]b[c]"]);
		expect(codesOf(compileClasses(["[x]]:p-4", "[a]b[c]:p-4"]))).toEqual(["RI-1004", "RI-1004"]);
		// The colon below a stray `)` used to stand at depth -1, so the class had
		// no variant and was one unknown utility; it is the variant `[a)]` now,
		// which the cascade refuses as selector text with an unbalanced paren.
		expect(parseUtility("[a)]:p-4")).toMatchObject({ variants: ["[a)]"], utility: "p" });
		const result = compileClasses(["[a)]:p-4"]);
		expect(result.rules).toEqual([]);
		expect(withCode(result, "RI-1004")).toEqual([
			expect.stringContaining('Unknown variant "[a)]"'),
		]);
	});

	it("refuses an arbitrary variant that is not one bracket", () => {
		// `[a]b[c]` starts and ends with a bracket, and was read as one; it
		// emitted the selector `:is(a]b[c)`, which no CSS parser reads.
		expect(compileClasses(["[a]b[c]:p-4"]).rules).toEqual([]);
	});
});
