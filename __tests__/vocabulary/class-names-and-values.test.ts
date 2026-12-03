/**
 * The vocabulary's readings of a class name and an arbitrary value, held to the
 * compiler's: a name the shared name grammar admits is read whole by every
 * reader of a class (css/names.ts), and an arbitrary value is read through one
 * split (vocabulary/arbitrary.ts) whichever layer asks — the compiler, or
 * `ri()` reading the spelling the author wrote.
 */

import { describe, expect, it } from "vitest";
import { classParts } from "../../src/vocabulary/class-parts.js";
import { arbitraryParts, headOf, isUnreadable } from "../../src/vocabulary/arbitrary.js";
import { arbitraryValueKind } from "../../src/vocabulary/colors.js";
import { parseUtility } from "../../src/utilities/parser.js";
import {
	isFontFamilyValue,
	isGradientPositionValue,
	isImageValue,
	isMaskStopPositionValue,
} from "../../src/vocabulary/family-values.js";
import { isMarkerClass, RELATIONAL_NAME_RE } from "../../src/vocabulary/markers.js";
import { riFor } from "../helpers/merge.js";
import { declsOf } from "../helpers/resolve.js";
import { compileClasses } from "../helpers/rules.js";

/** `ri()` bound to the shipped defaults, so no merge here reads what another suite published. */
const ri = riFor();

/** A class value as the engine reads it: the value the parse keeps, and its split. */
const engine = (value: string) => {
	const { value: kept, parts } = parseUtility(`from-${value}`);
	return [kept ?? "", parts] as const;
};

/** Whether `ri()` reads a class's arbitrary value as one no family has. */
const unreadable = (className: string): boolean => {
	return isUnreadable(headOf(className));
};

/** The position `mask-t-from-<value>` writes, or null when it writes none. */
const maskPosition = (value: string): string | null =>
	declsOf(`mask-t-from-${value}`)?.["--ri-mask-top-from-position"] ?? null;

describe("a type hint is a run of CSS name characters", () => {
	it("reads a hint the ASCII grammar stopped short of", () => {
		expect(arbitraryParts("[café:red]")).toMatchObject({ hint: "café", written: "red" });
		// A hint names a type or names none; it is never part of the colour.
		expect(arbitraryValueKind(arbitraryParts("[café:red]"))).toBe("other");
	});

	it("refuses a class whose hint names no type, on both layers", () => {
		expect(unreadable("border-[café:bar]")).toBe(true);
		const { rules, codes } = compileClasses(["border-[café:bar]"]);
		expect(rules).toEqual([]);
		expect(codes).toContain("RI-1002");
		// `ri()` claims nothing for it, so the colour beside it stays.
		expect(ri("border-red-500 border-[café:bar]")).toBe("border-red-500 border-[café:bar]");
	});

	it("reads an unterminated value's hint right after its opener", () => {
		expect(unreadable("bg-[foo:bar")).toBe(true);
		expect(unreadable("bg-[3px")).toBe(false);
	});
});

describe("a named group's anchor is a CSS name", () => {
	it("is a marker, and an anchor a variant names", () => {
		expect(RELATIONAL_NAME_RE.test("café")).toBe(true);
		expect(RELATIONAL_NAME_RE.test("a/b")).toBe(false);
		expect(isMarkerClass({ raw: "group/café", utility: "group/café" })).toBe(true);
		expect(classParts("group-hover/café:underline")).toMatchObject({
			variants: ["group-hover/café"],
			utility: "underline",
		});
	});

	it("compiles the variant against the marker of that name", () => {
		const { css, codes } = compileClasses(["group-hover/café:underline", "group/café"]);
		expect(codes).toEqual([]);
		expect(css).toContain(".group\\/café:hover");
		expect(css).toContain("text-decoration-line: underline");
	});
});

describe("a family's reading of an arbitrary value is the compiler's", () => {
	it("reads a custom property with a fallback as the compiler does", () => {
		// `font-(--stack,serif)` is `[var(--stack,serif)]`, which opens with
		// `var(`: the weight to Tailwind 4.3.3, and so to both layers here. The
		// `family-name` hint is how either spelling asks for the family.
		expect(isFontFamilyValue(arbitraryParts("(--stack,serif)"))).toBe(false);
		expect(isFontFamilyValue(arbitraryParts("(--stack)"))).toBe(false);
		expect(isFontFamilyValue(arbitraryParts("(family-name:--stack)"))).toBe(true);
		expect(ri("font-(--stack,serif) font-bold")).toBe("font-bold");
		expect(ri("font-(family-name:--stack) font-bold")).toBe("font-(family-name:--stack) font-bold");
	});

	it("reads an image through the same split", () => {
		expect(isImageValue(arbitraryParts("[url(/a.png)]"))).toBe(true);
		expect(isImageValue(arbitraryParts("[image:linear-gradient(red,blue)]"))).toBe(true);
		expect(isImageValue(arbitraryParts("(image:--x)"))).toBe(true);
		expect(isImageValue(arbitraryParts("(--x)"))).toBe(false);
		expect(isImageValue(arbitraryParts("[red]"))).toBe(false);
	});

	it("reads a stop's position once, for the resolver and for ri()", () => {
		// The engine asks of the parse — the hint taken off, carried in the split
		// — and ri() of the written value: one answer. Only the engine writes it.
		const written = (value: string) => [value, arbitraryParts(value)] as const;
		for (const value of ["[length:20px]", "[20px]", "50%", "[red]", "[color:3px]"]) {
			expect(isGradientPositionValue(...engine(value)), value).toBe(
				isGradientPositionValue(...written(value)),
			);
			expect(isMaskStopPositionValue(...engine(value)), value).toBe(
				isMaskStopPositionValue(...written(value)),
			);
		}
		expect(isMaskStopPositionValue(...written("1_5"))).toBe(true);
		expect(isMaskStopPositionValue(...written("(--x)"))).toBe(true);
		expect(declsOf("from-[length:20px]")).toEqual({ "--ri-gradient-from-position": "20px" });
		expect(maskPosition("1_5")).toBe("calc(1.5 * var(--spacing))");
		expect(maskPosition("[red]")).toBeNull();
		expect(maskPosition("(--x)")).toBe("var(--x)");
		expect(maskPosition("[color:3px]")).toBeNull();
	});

	it("lets a hint decide a mask stop on both layers", () => {
		// A hint other than `color` is the position, as on every family with two
		// readings: the engine read the value past the hint and found a colour.
		expect(isMaskStopPositionValue(...engine("[length:red]"))).toBe(true);
		expect(isMaskStopPositionValue("[length:red]", arbitraryParts("[length:red]"))).toBe(true);
		expect(maskPosition("[length:red]")).toBe("red");
		const { rules } = compileClasses(["mask-t-from-[length:var(--edge)]"]);
		expect(rules).toHaveLength(1);
	});
});

describe("a custom property a class names is a CSS name", () => {
	it.each([
		["p-(--café)", "padding: var(--café)"],
		["p-(--2x)", "padding: var(--2x)"],
		["bg-black/(--café)", "oklch(0 0 0) var(--café)"],
		["[--café:1px]", "--café: 1px"],
	])("compiles %s", (cls, declaration) => {
		const { css, codes } = compileClasses([cls]);
		expect(codes).toEqual([]);
		expect(css).toContain(declaration);
	});

	it("is claimed by ri() as the compiler reads it", () => {
		expect(ri("p-2 p-(--café)")).toBe("p-(--café)");
		expect(ri("[--café:1px] [--café:2px]")).toBe("[--café:2px]");
	});

	it("is still no name without a character after the dashes", () => {
		// `p-(--)`, on every root, is utilities/arbitrary.test.ts's ("what no root reads").
		expect(compileClasses(["[--:1px]"]).rules).toEqual([]);
	});
});
