/**
 * The named scales as the editor entry publishes them (editor/scales.ts): read
 * off the engine's own scale rows, so each row says what the theme does with
 * the directive — checked here against a theme that declares one of each.
 */

import { describe, expect, test } from "vitest";
import { THEME_SCALES } from "../../src/editor/scales.js";
import { listThemeTokens } from "../../src/editor/tokens.js";
import { BARE_SCALE_KEY } from "../../src/entries/editor.js";
import { shippedDefaults, themeOf } from "../helpers/engine/theme.js";

describe("THEME_SCALES", () => {
	test("lists each named scale once, the palette, the spacing base and the ranges apart", () => {
		const directives = THEME_SCALES.map(({ directive }) => directive);
		expect(new Set(directives).size).toBe(directives.length);
		expect(directives).toEqual(
			expect.arrayContaining([
				"text",
				"font",
				"breakpoint",
				"shadow",
				"weight",
				"rounded",
				"animate",
			]),
		);
		for (const apart of ["color", "spacing", "fluid", "utility", "custom"]) {
			expect(directives).not.toContain(apart);
		}
	});

	test.each([
		["weight", { field: "weights", prefix: "font", liftsBlocks: true }],
		["text", { field: "textSizes", prefix: "text", liftsBlocks: true }],
		["rounded", { field: "radii", prefix: "rounded", liftsBlocks: true }],
		["ease", { field: "easing", prefix: "ease", liftsBlocks: true }],
		["breakpoint", { field: "breakpoints", prefix: "", liftsBlocks: false }],
		["font", { field: "fonts", prefix: "font", liftsBlocks: false }],
	] as const)("says what @%s fills and makes", (directive, row) => {
		expect(THEME_SCALES.find((scale) => scale.directive === directive)).toEqual({
			directive,
			...row,
		});
	});

	test("names a field the session's tokens hold, for every row", () => {
		const tokens = listThemeTokens(shippedDefaults());
		for (const { directive, field } of THEME_SCALES)
			expect(tokens, directive).toHaveProperty(field);
	});

	test("lifts a block exactly where the theme makes a utility of it", () => {
		for (const { directive, prefix, liftsBlocks } of THEME_SCALES) {
			// Where no block is lifted, @breakpoint (RI-1053) and @font (RI-1221) say
			// they skipped one.
			const theme = themeOf(`@${directive} {\n\tlifted {\n\t\tcolor: red;\n\t}\n}\n`, {
				expecting: ["RI-1053", "RI-1221"],
			});
			const made = theme.customUtilities.map(({ name }) => name);
			expect(made, directive).toEqual(liftsBlocks ? [`${prefix}-lifted`] : []);
		}
	});

	test("is frozen, and the bare key is the theme's", () => {
		expect(Object.isFrozen(THEME_SCALES)).toBe(true);
		expect(BARE_SCALE_KEY).toBe("DEFAULT");
	});
});
