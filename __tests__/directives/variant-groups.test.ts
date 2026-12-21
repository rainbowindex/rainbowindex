/**
 * Variant groups: `hover:{a b}` is `hover:a hover:b`, as the editor entry
 * expands markup (`expandVariantGroups`) and as an `@apply` body expands its
 * parenthesised form (`expandApplyBodyGroups`), which reads the same groups
 * and so expands each the same; the diagnostics of what expansion refuses; and
 * where a group opens, read in one character set so that every reader of a
 * group agrees on it.
 */

import { describe, expect, test } from "vitest";
import { expandApplyBodyGroups } from "../../src/directives/apply-groups.js";
import { expandVariantGroups } from "../../src/editor/index.js";
import {
	opensGroup,
	readGroupPrefix,
	MAX_EXPANSION_GROWTH,
	MAX_EXPANSION_INPUT_LENGTH,
	MAX_VARIANT_GROUP_DEPTH,
} from "../../src/vocabulary/groups.js";
import { readFile } from "../helpers/engine/candidates.js";
import { hearing, withCode } from "../helpers/kit/diagnostics.js";

/** `depth` groups, each the only member of the one around it, around `x`. */
const nest = (depth: number): string => `${"a:{".repeat(depth)}x${"}".repeat(depth)}`;

/** Expanding `input` as markup, and what that reported. */
const expansion = (input: string, path?: string) =>
	hearing((report) => expandVariantGroups(input, report, path));

/** `braces` with each group delimiter in the `@apply` body's spelling. */
const toParens = (braces: string): string => braces.replaceAll("{", "(").replaceAll("}", ")");

/**
 * Groups both forms expand, written in braces; the parenthesised form of each
 * is its braces as parentheses. A row whose braces are not all group
 * delimiters is the markup form's alone.
 */
const GROUP_CASES = [
	[
		"hover:{text-red-500 bg-blue-100 underline}",
		"hover:text-red-500 hover:bg-blue-100 hover:underline",
	],
	["sm:hover:{bg-gray-700 text-white}", "sm:hover:bg-gray-700 sm:hover:text-white"],
	[
		"focus:{outline-2 outline-blue-500} disabled:{opacity-50 cursor-not-allowed}",
		"focus:outline-2 focus:outline-blue-500 disabled:opacity-50 disabled:cursor-not-allowed",
	],
	["md:{flex gap-4 items-center}", "md:flex md:gap-4 md:items-center"],
	["dark:{bg-gray-900 text-white}", "dark:bg-gray-900 dark:text-white"],
	["flex items-center p-4", "flex items-center p-4"],
	["hover:{underline}", "hover:underline"],
	["flex hover:{bg-blue text-white} p-4", "flex hover:bg-blue hover:text-white p-4"],
	["hover:{  a   b  }", "hover:a hover:b"],
	[
		"px-2 hover:{bg-red-500 underline} sm:{p-4 gap-2}",
		"px-2 hover:bg-red-500 hover:underline sm:p-4 sm:gap-2",
	],
	// A nested body is expanded before the prefix is distributed. Split on
	// whitespace first, an inner group either survived as one member
	// (`sm:hover:{a}`, a class that matches nothing) or was cut at its own space
	// (`hover:{a`, `b}`); neither reached the resolver, and nothing failed.
	["sm:{hover:{underline} p-4}", "sm:hover:underline sm:p-4"],
	["sm:{hover:{a-1 b-2} c-3}", "sm:hover:a-1 sm:hover:b-2 sm:c-3"],
	["a:{b:{c:{x y} z} w}", "a:b:c:x a:b:c:y a:b:z a:w"],
	["px-2 sm:{hover:{a b} p-4} m-1", "px-2 sm:hover:a sm:hover:b sm:p-4 m-1"],
	["hover:{focus:{a b} sm:{c}}", "hover:focus:a hover:focus:b hover:sm:c"],
	// A bracket is read the way the compiler reads it: by depth, quotes opaque.
	// A nested bracket closes at its own `]`, so the whitespace inside the outer
	// one stays inside it — the member is one unreachable class the token scan
	// reports (RI-1412), not `hover:b]`, a class nobody wrote — and a quoted `]`
	// ends neither the bracket nor the group.
	["hover:{x-[[a] b] p-2}", "hover:x-[[a] b] hover:p-2"],
	["sm:{content-['a]'] p-2}", "sm:content-['a]'] sm:p-2"],
	// A `!` after a group is the group's, so every class in it is important —
	// it was the last member's alone. A nested group takes one of its own; a
	// member marked already keeps one.
	["hover:{p-4 p-2}!", "hover:p-4! hover:p-2!"],
	["hover:{p-4! p-2}!", "hover:p-4! hover:p-2!"],
	["sm:{hover:{p-1 p-2}! m-1}", "sm:hover:p-1! sm:hover:p-2! sm:m-1"],
	["sm:{hover:{p-1 p-2} m-1}!", "sm:hover:p-1! sm:hover:p-2! sm:m-1!"],
	["hover:{p-4 p-2}!!", "hover:p-4! hover:p-2!!"],
	// A leading `!` is no syntax, and marks nothing.
	["!hover:{p-4 p-2}", "!hover:p-4 hover:p-2"],
	// The expander read a prefix in ASCII `[\w@-]` while the class-token grammar
	// read it in `[\w${CSS_NAME_CHARS}.@-]`, so the two halves of one scan
	// disagreed on which prefixes open a group. These are the prefixes the
	// wider, documented set opens.
	["café:{p-1 p-2}", "café:p-1 café:p-2"],
	["ふわっ:{p-1 p-2}", "ふわっ:p-1 ふわっ:p-2"],
	["x.y:{a b}", "x.y:a x.y:b"],
	["sm:café:{a b}", "sm:café:a sm:café:b"],
] as const;

describe("a variant group", () => {
	test.each(GROUP_CASES)("expands %s, in braces and in parentheses", (input, expected) => {
		expect(expansion(input)).toMatchObject({ value: expected, codes: [] });
		expect(hearing((report) => expandApplyBodyGroups(toParens(input), report))).toMatchObject({
			value: expected,
			codes: [],
		});
	});

	test.each([
		// A braced value inside an arbitrary value is the value's.
		["hover:{content-['{'] bg-red-500}", "hover:content-['{'] hover:bg-red-500"],
		// `[&:hover]:` opens no group, at any depth: a limitation that changed
		// with depth would be two limitations.
		["sm:{[&:hover]:{px-2} p-4}", "sm:[&:hover]:{px-2} sm:p-4"],
	])("expands %s in markup", (input, expected) => {
		expect(expandVariantGroups(input)).toBe(expected);
	});
});

describe("what expansion refuses", () => {
	test("returns input past the length limit verbatim, with RI-1407", () => {
		const input = `${"a".repeat(MAX_EXPANSION_INPUT_LENGTH + 1)}{`;
		expect(expansion(input)).toMatchObject({ value: input, codes: ["RI-1407"] });
	});

	test("drops each group the growth budget cannot take whole, says so once, and reads on", () => {
		// Each group copies a 12-character prefix onto every member and consumes
		// two characters a member plus 14, so it adds 12 a member less 15. The
		// first fits the budget; the second would not, and neither would the
		// third with what the first added. What follows them still expands.
		const members = Math.ceil((MAX_EXPANSION_GROWTH * 0.6) / 12);
		const adds = 12 * members - 15;
		expect([adds <= MAX_EXPANSION_GROWTH, 2 * adds > MAX_EXPANSION_GROWTH]).toEqual([true, true]);
		const group = `hover:focus:{${"a ".repeat(members)}}`;
		const { value, codes } = expansion(`${group} ${group} ${group} sm:{p-2} p-3`);
		expect(codes).toEqual(["RI-1408"]);
		const tokens = value.split(" ").filter(Boolean);
		expect(tokens.filter((token) => token === "hover:focus:a")).toHaveLength(members);
		expect(tokens.slice(members)).toEqual(["sm:p-2", "p-3"]);
	});

	// The budget bounds what expansion adds. Counting plain pass-through text
	// against it made every source file over 100,000 characters warn, since a
	// lone `{` anywhere is enough to start the walk.
	test("says nothing of a large file that holds no variant group", () => {
		const input = `const x = { a: 1 };\n${"// a plain line with no variant group in it\n".repeat(4_000)}`;
		expect(input.length).toBeGreaterThan(MAX_EXPANSION_GROWTH);
		expect(expansion(input)).toMatchObject({ value: input, codes: [] });
	});

	// One group copies its prefix onto every member, so it can outgrow the whole
	// budget by itself. Sizing it only between groups would build the string the
	// budget exists to prevent before noticing.
	test("drops a single over-budget group whole", () => {
		const input = `p-1 ${"x".repeat(2_000)}:{${"a ".repeat(2_000)}} p-2`;
		expect(expansion(input)).toMatchObject({ value: "p-1   p-2", codes: ["RI-1408"] });
	});

	test("leaves no level of a nested over-budget group behind, as a token or verbatim", () => {
		// Fifteen members under a prefix of a twelfth of the budget, on a line the
		// token scan still reads. Left verbatim, the scan read `hover`, `a`, …,
		// `q` out of it, each a class with no prefix at all.
		const prefix = "x".repeat(Math.ceil(MAX_EXPANSION_GROWTH / 12));
		const input = `${prefix}:{hover:{a b c d e f} g h i j k l m n o q} p-2`;
		expect(expansion(input)).toMatchObject({ value: "  p-2", codes: ["RI-1408"] });
		expect([...readFile({ content: input }).classes]).toEqual(["p-2"]);
	});

	test("expands every level within the depth limit", () => {
		expect(expansion(nest(MAX_VARIANT_GROUP_DEPTH))).toMatchObject({
			value: `${"a:".repeat(MAX_VARIANT_GROUP_DEPTH)}x`,
			codes: [],
		});
	});

	test("drops a group nested past the depth limit whole, with RI-1409", () => {
		// No level of it is left to compile without the prefixes outside it; what
		// is around it is read as ever.
		expect(expansion(`p-1 ${nest(MAX_VARIANT_GROUP_DEPTH + 1)} hover:{p-2}`)).toMatchObject({
			value: "p-1   hover:p-2",
			codes: ["RI-1409"],
		});
		// The `!` that marks it is the group's, and goes with it.
		expect(expandVariantGroups(`p-1 ${nest(MAX_VARIANT_GROUP_DEPTH + 1)}! p-2`)).toBe("p-1   p-2");
	});

	test("reads a brace past the depth limit that never closes as no group", () => {
		const unclosed = `${"a:{".repeat(MAX_VARIANT_GROUP_DEPTH + 1)}x`;
		expect(expansion(unclosed)).toMatchObject({ value: unclosed, codes: [] });
	});

	test("names the source file in what it reports", () => {
		const { warnings } = expansion(nest(MAX_VARIANT_GROUP_DEPTH + 1), "src/App.tsx");
		expect(withCode(warnings, "RI-1409")).toEqual([expect.stringContaining("src/App.tsx:")]);
	});
});

describe("readGroupPrefix", () => {
	test("finds the brace after runs of segment characters, each closed by a colon", () => {
		expect(readGroupPrefix("sm:hover:{a b}", 0, 14)).toEqual({ open: 9, scanned: 9 });
		expect(readGroupPrefix("@md:{a}", 0, 7).open).toBe(4);
	});

	test.each(["[&:hover]:{a}", "group-hover/item:{a}", "a{b}", ":{a}", "sm:hover"])(
		"opens nothing in %s: a bracket, a slash, or a brace no colon precedes",
		(input) => {
			expect(readGroupPrefix(input, 0, input.length).open).toBe(-1);
		},
	);

	test("says how far it read, so a scan that found nothing can skip it", () => {
		expect(readGroupPrefix("sm:hover x", 0, 10)).toEqual({ open: -1, scanned: 8 });
		expect(readGroupPrefix("sm:[x]", 0, 6)).toEqual({ open: -1, scanned: 3 });
	});

	test("is bounded by `end`", () => {
		expect(readGroupPrefix("sm:{a}", 0, 3).open).toBe(-1);
	});
});

describe("the segment characters", () => {
	test("are the class-token grammar's: name characters, `.`, `@`, `_` and `-`", () => {
		// A one-character prefix opens a group exactly when the character is a segment's.
		const opens = (ch: string) => readGroupPrefix(`${ch}:{`, 0, ch.length + 2).open !== -1;
		for (const ch of ["a", "Z", "0", "_", "-", "@", ".", "é", "ふ", "𝒜"]) {
			expect(opens(ch), ch).toBe(true);
		}
		for (const ch of [":", "{", "[", "/", "*", " ", "!", "、", "🌀"]) {
			expect(opens(ch), ch).toBe(false);
		}
		// Half a surrogate pair is no character.
		expect(opens("\ud835")).toBe(false);
	});

	test("end a prefix in the look-behind form exactly where the forward read does", () => {
		for (const [input, at] of [
			["hover:{", 6],
			["café:{", 5],
			["x.y:{", 4],
			["𝒜:{", 3],
		] as const) {
			expect(opensGroup(input, at), input).toBe(true);
			expect(readGroupPrefix(input, 0, input.length).open, input).toBe(at);
		}
		// The look-behind asks nothing of the delimiter, so the paren form reads it too.
		expect(opensGroup("café:(", 5)).toBe(true);
		for (const [input, at] of [
			["]:{", 2],
			[":{", 1],
			["a{", 1],
			["🌀:{", 3],
		] as const) {
			expect(opensGroup(input, at), input).toBe(false);
		}
	});
});
