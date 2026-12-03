/**
 * The editor's class-list readers (editor/class-text.ts): where a variant group
 * opens and closes, where a bracket closes, and a list's members — each the
 * class grammar's own reading, at the edges where a reader of one's own goes
 * wrong: a group prefix past ASCII, a brace inside a bracket, an escape.
 */

import { describe, expect, test } from "vitest";
import {
	bracketClose,
	classListSpans,
	groupClose,
	opensGroup,
} from "../../src/editor/class-text.js";
import { expandVariantGroups } from "../../src/entries/editor.js";

/** The members of `text`, as written. */
const members = (text: string) =>
	classListSpans(text).map(({ start, end }) => text.slice(start, end));

describe("opensGroup", () => {
	test.each([
		["a variant's group", "hover:{p-2}", 6, true],
		["a stack of variants", "sm:hover:{p-2}", 9, true],
		["a segment past ASCII", "café:{p-2}", 5, true],
		["a segment with a dot", "data-a.b:{p-2}", 9, true],
		["`@apply`'s paren group", "hover:(p-2)", 6, true],
		["an arbitrary variant", "[&]:{p-2}", 4, false],
		["no colon before it", "a{p-2}", 1, false],
		["a colon alone", ":{p-2}", 1, false],
	] as const)("%s", (_name, text, at, opens) => {
		expect(opensGroup(text, at)).toBe(opens);
	});

	test("agrees with the expander on where a group opens", () => {
		// The rule a host writes groups by is the one the build expands them by.
		for (const text of ["café:{p-2 m-1}", "hover:{p-2 m-1}", "[&]:{p-2 m-1}"]) {
			const open = text.indexOf("{");
			const expanded = expandVariantGroups(text) !== text;
			expect(opensGroup(text, open), text).toBe(expanded);
		}
	});
});

describe("groupClose and bracketClose", () => {
	test.each([
		["a group", "hover:{p-2}", 6, 10],
		["a nested group", "sm:{hover:{p-2} m-1}", 3, 19],
		["a brace in a bracket closes nothing", "hover:{content-['}'] p-2}", 6, 24],
		["a paren group", "hover:(p-2 m-1)", 6, 14],
		["a group that never closes", "hover:{p-2", 6, -1],
	] as const)("%s", (_name, text, open, close) => {
		expect(groupClose(text, open)).toBe(close);
	});

	test.each([
		["a bracket", "p-[3px]", 2, 6],
		["a quoted `]`", "content-['\\]']", 8, 13],
		["a nested bracket", "has-[[data-x]]", 4, 13],
		["a bracket that never closes", "p-[3px", 2, -1],
	] as const)("%s", (_name, text, open, close) => {
		expect(bracketClose(text, open)).toBe(close);
	});
});

describe("classListSpans", () => {
	test("cuts at whitespace outside every group, paren and bracket", () => {
		expect(members("  px-4 hover:{p-2 m-1}! [content:'a b'] calc(1 2) py-1 ")).toEqual([
			"px-4",
			"hover:{p-2 m-1}!",
			"[content:'a b']",
			"calc(1 2)",
			"py-1",
		]);
	});

	test("reads CSS whitespace, not JavaScript's", () => {
		// A no-break space is part of the class beside it, as the markup scanner reads it.
		expect(members("a\tb\nc d")).toEqual(["a", "b", "c d"]);
	});

	test("holds the rest of the list in a delimiter that never closes", () => {
		expect(members("a hover:{b c")).toEqual(["a", "hover:{b c"]);
	});

	test("reads only the range it is handed, at its offsets", () => {
		const text = 'class="p-2 m-1"';
		expect(classListSpans(text, 7, 14)).toEqual([
			{ start: 7, end: 10 },
			{ start: 11, end: 14 },
		]);
	});
});
