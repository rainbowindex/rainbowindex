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
import { appliedUtilities } from "../../src/utilities/applied.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { codesOf, messagesOf } from "../helpers/diagnostics.js";
import { withFixtures } from "../helpers/theme.js";
import { STATIC_MONO, VARIABLE_SANS, withFonts } from "../helpers/weight-fonts.js";
import { collect } from "../../src/report.js";

const theme = withFonts(withFixtures(["scales", "typography"]), VARIABLE_SANS, STATIC_MONO);

/** The list check, as every surface's utilities carry it; nothing here resolves a class. */
const { checkList } = appliedUtilities(() => null);

/** The warnings one applied class list raises, parsed the way every surface hands it over. */
function check(...classes: string[]): string[] {
	const warnings = collect();
	checkList(
		classes.map((cls) => parseUtility(cls)),
		theme,
		warnings,
	);
	return messagesOf(warnings);
}

describe("the per-family weight check", () => {
	it("warns when the named family lacks the weight another font has", () => {
		const warnings = check("font-mono", "font-550");
		expect(codesOf(warnings)).toEqual(["RI-1504"]);
		expect(warnings[0]).toContain("Fira Code doesn't provide weight 550");
		expect(warnings[0]).toContain("It has 400, 700");
	});

	it("stays quiet when the named family has the weight", () => {
		expect(check("font-sans", "font-550")).toEqual([]);
		expect(check("font-mono", "font-700")).toEqual([]);
	});

	it("stays quiet when no font has the weight", () => {
		expect(check("font-mono", "font-200")).toEqual([]);
		expect(check("font-mono", "font-1000")).toEqual([]);
	});

	it("stays quiet when the list names no family", () => {
		expect(check("font-550")).toEqual([]);
		expect(check("font-bold", "font-550")).toEqual([]);
	});

	it("reads the last family in the list", () => {
		expect(check("font-mono", "font-sans", "font-550")).toEqual([]);
		expect(codesOf(check("font-sans", "font-mono", "font-550"))).toEqual(["RI-1504"]);
	});

	it("pairs a family and a weight only inside one variant group", () => {
		expect(check("md:font-mono", "font-550")).toEqual([]);
		expect(check("font-mono", "md:font-550")).toEqual([]);
		expect(codesOf(check("md:font-mono", "md:font-550"))).toEqual(["RI-1504"]);
	});

	it("ignores a family slot the theme does not load", () => {
		expect(check("font-serif", "font-550")).toEqual([]);
	});

	it("ignores weights outside the CSS range", () => {
		expect(check("font-mono", "font-0", "font-1500")).toEqual([]);
	});

	it("reads a `@weight` token by its name first, as the class does", () => {
		// A token named like a number is the token, on both readings.
		const named = { ...theme, weights: { ...theme.weights, "550": 400 } };
		const warnings = collect();
		checkList([parseUtility("font-mono"), parseUtility("font-550")], named, warnings);
		expect(messagesOf(warnings)).toEqual([]);
	});
});
