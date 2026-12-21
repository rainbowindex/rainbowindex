/**
 * Reading an arbitrary value's parts (vocabulary/arbitrary.ts). A type hint
 * (`[length:1px]`, `(color:--x)`) comes off the value in one place,
 * `arbitraryParts`, so the parser and `ri()`'s split agree on every spelling of
 * it. A hint is a run of CSS name characters, and one that names no type leaves
 * the value with no reading on either layer.
 */

import { describe, expect, it } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { arbitraryParts, headOf, isUnreadable } from "../../src/vocabulary/arbitrary.js";
import { arbitraryValueKind } from "../../src/vocabulary/colors.js";
import { riFor } from "../helpers/engine/merge.js";
import { declsOf } from "../helpers/engine/resolve.js";
import { compileClasses } from "../helpers/engine/rules.js";

/** `ri()` bound to the shipped defaults, so no merge here reads what another suite published. */
const ri = riFor();

describe("a type hint", () => {
	it("comes off the value past a modifier too, and the split keeps it", () => {
		expect(parseUtility("bg-[foo:x]/50")).toMatchObject({
			utility: "bg",
			value: "[x]/50",
			parts: { hint: "foo", written: "x", modifier: "50", empty: false },
		});
	});

	it("is the same hint to the merge's split", () => {
		expect(arbitraryParts("[foo:x]/50")).toEqual({
			hint: "foo",
			written: "x",
			modifier: "50",
			empty: false,
		});
	});

	it("is the same hint to the parser's bracket reader, in both spellings", () => {
		expect(parseUtility("bg-[foo:x]")).toMatchObject({
			value: "[x]",
			parts: { hint: "foo", written: "x", modifier: null, empty: false },
		});
		expect(parseUtility("bg-(foo:--x)")).toMatchObject({
			value: "[var(--x)]",
			parts: { hint: "foo" },
		});
	});

	it("that names no type is unreadable to the merge's split; one that names a type is read", () => {
		expect(isUnreadable(headOf("[foo:x]/50"))).toBe(true);
		expect(declsOf("bg-[color:red]/50")).toEqual({
			"background-color": "color-mix(in oklab, red 50%, transparent)",
		});
	});
});

describe("a type hint is a run of CSS name characters", () => {
	it("reads a hint the ASCII grammar stopped short of", () => {
		expect(arbitraryParts("[café:red]")).toMatchObject({ hint: "café", written: "red" });
		// A hint names a type or names none; it is never part of the colour.
		expect(arbitraryValueKind(arbitraryParts("[café:red]"))).toBe("other");
	});

	it("refuses a class whose hint names no type, on both layers", () => {
		expect(isUnreadable(headOf("border-[café:bar]"))).toBe(true);
		const { rules, codes } = compileClasses(["border-[café:bar]"]);
		expect(rules).toEqual([]);
		expect(codes).toContain("RI-1002");
		// `ri()` claims nothing for it, so the colour beside it stays.
		expect(ri("border-red-500 border-[café:bar]")).toBe("border-red-500 border-[café:bar]");
	});

	it("reads an unterminated value's hint right after its opener", () => {
		expect(isUnreadable(headOf("bg-[foo:bar"))).toBe(true);
		expect(isUnreadable(headOf("bg-[3px"))).toBe(false);
	});
});
