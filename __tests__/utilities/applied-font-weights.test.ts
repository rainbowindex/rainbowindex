/**
 * The per-family weight check on an applied class list (utilities/typography.ts
 * `checkAppliedFontWeights`, the `checkList` of every surface's
 * `appliedUtilities`): where one variant group names a font family and a
 * numeric weight, RI-1504 when that family lacks the weight another loaded font
 * has. A weight no font has is the union check's to report (`resolveFont`), so
 * this one stays quiet there. Every surface that expands an `@apply` runs it
 * per statement (cascade/apply.ts).
 */

import { describe, expect, it } from "vitest";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { appliedUtilities } from "../../src/utilities/applied.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import { withFixtures } from "../helpers/engine/theme.js";
import { STATIC_MONO, VARIABLE_SANS, withFonts } from "./weight-fonts.js";

const theme = withFonts(withFixtures(["scales", "typography"]), VARIABLE_SANS, STATIC_MONO);

/** The list check, as every surface's utilities carry it; nothing here resolves a class. */
const { checkList } = appliedUtilities(() => null);

/** What one applied class list reports under `on`, parsed the way every surface hands it over. */
const check = (classes: readonly string[], on: ResolvedTheme = theme) =>
	hearing((report) =>
		checkList(
			classes.map((cls) => parseUtility(cls)),
			on,
			report,
		),
	);

/** The codes one applied class list reports. */
const codes = (...classes: string[]) => check(classes).codes;

describe("the per-family weight check", () => {
	it("warns when the named family lacks the weight another font has", () => {
		const said = check(["font-mono", "font-550"]);
		expect(said.codes).toEqual(["RI-1504"]);
		expect(said.warnings[0]).toContain("Fira Code doesn't provide weight 550");
		expect(said.warnings[0]).toContain("It has 400, 700");
	});

	it("stays quiet when the named family has the weight", () => {
		expect(codes("font-sans", "font-550")).toEqual([]);
		expect(codes("font-mono", "font-700")).toEqual([]);
	});

	it("stays quiet when no font has the weight", () => {
		expect(codes("font-mono", "font-200")).toEqual([]);
		expect(codes("font-mono", "font-1000")).toEqual([]);
	});

	it("stays quiet when the list names no family", () => {
		expect(codes("font-550")).toEqual([]);
		expect(codes("font-bold", "font-550")).toEqual([]);
	});

	it("reads the last family in the list", () => {
		expect(codes("font-mono", "font-sans", "font-550")).toEqual([]);
		expect(codes("font-sans", "font-mono", "font-550")).toEqual(["RI-1504"]);
	});

	it("pairs a family and a weight only inside one variant group", () => {
		expect(codes("md:font-mono", "font-550")).toEqual([]);
		expect(codes("font-mono", "md:font-550")).toEqual([]);
		expect(codes("md:font-mono", "md:font-550")).toEqual(["RI-1504"]);
	});

	it("ignores a family slot the theme does not load", () => {
		expect(codes("font-serif", "font-550")).toEqual([]);
	});

	// A built-in slot `@font` leaves alone is its system slot, a family like any
	// other: named last, it is the family, and its system stack has every weight.
	it("reads a built-in slot `@font` leaves alone as the last family", () => {
		expect(codes("font-mono", "font-serif", "font-550")).toEqual([]);
	});

	it("ignores weights outside the CSS range", () => {
		expect(codes("font-mono", "font-0", "font-1500")).toEqual([]);
	});

	it("reads a `@weight` token by its name first, as the class does", () => {
		// A token named like a number is the token, on both readings.
		const named = { ...theme, weights: { ...theme.weights, "550": 400 } };
		expect(check(["font-mono", "font-550"], named).codes).toEqual([]);
	});
});
