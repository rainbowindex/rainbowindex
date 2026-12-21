/**
 * The `@color` body (directives/color.ts): an entry's block and the options
 * it takes — `value:` or `ramp:`, a `dark:` override, `parabolic` — and
 * what a body does to the shipped palette.
 *
 * Most cases read one body on its own (helpers/engine/directive-bodies.ts), as the
 * resolver reads it; the rest read the whole stylesheet.
 *
 * What a value reads as is color-value.test.ts's, and what the palette makes
 * of a name once every block is in is color-names.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { colorOf, parseColorBody } from "../helpers/engine/directive-bodies.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { readTheme, shippedDefaults, themeOf } from "../helpers/engine/theme.js";
import { ownEntries } from "./kit.js";

describe("an @color entry's block", () => {
	it("takes `value:` for a colour that is not a ramp, and `ramp:` for one that is", () => {
		const { theme, codes } = readTheme(
			"@color {\n\tsurface { value: oklch(0.98 0.01 250); }\n\tpaperish { value: oklch(0.98 0 0) / oklch(0.15 0 0); }\n\tbrand { ramp: 0.18 330; }\n}",
		);
		expect(codes).toEqual([]);
		expect(theme.colors.surface).toEqual({ type: "explicit", value: "oklch(0.98 0.01 250)" });
		expect(theme.colors.paperish).toMatchObject({ type: "pair" });
		expect(theme.colors.brand).toEqual({
			type: "generative",
			chroma: 0.18,
			hue: 330,
			parabolic: true,
		});
	});

	it("with neither is reported, and defines nothing (RI-1126)", () => {
		const { theme, codes } = readTheme("@color { broken { data-theme: true; } }");
		expect(codes).toEqual(["RI-1126"]);
		expect(theme.colors.broken).toBeUndefined();
	});

	it("is read only once its entry's name is one the theme can hold (RI-1035)", () => {
		// The name is checked before the block, as in every body of names: a
		// block under a name nothing can use is not read, so says nothing more.
		const { theme, codes } = readTheme("@color { Bad.name { data-theme: maybe; } }");
		expect(codes).toEqual(["RI-1035"]);
		expect(theme.colors["Bad.name"]).toBeUndefined();
	});

	it("reads a `dark: shift …` override as the strategy, not as a bare flag", () => {
		// `shift` inside the dark value looks like a keyword; the statement-wise
		// parse is what keeps it from being read as one.
		expect(
			colorOf(
				"brand { ramp: 0.18 330; data-theme: true; dark: shift chroma +0.02 hue +10; }",
				"brand",
			),
		).toEqual({
			color: {
				type: "generative",
				chroma: 0.18,
				hue: 330,
				parabolic: true,
				themeable: true,
				dark: { strategy: "shift", chromaDelta: 0.02, hueDelta: 10 },
			},
			codes: [],
		});
	});

	it.each([
		["chroma +0.02 hue +10", 0.02, 10],
		// What Prettier writes for the line above: a sign is one with its number.
		["chroma + 0.02 hue + 10", 0.02, 10],
		["chroma - 0.02 hue - 10", -0.02, -10],
	])("reads `dark: shift %s` as the shift it says", (shift, chromaDelta, hueDelta) => {
		const { color } = colorOf(`brand { ramp: 0.18 330; dark: shift ${shift}; }`, "brand");
		expect(color).toMatchObject({ dark: { strategy: "shift", chromaDelta, hueDelta } });
	});

	it.each([
		"brand { ramp: 0.18 330; inline; dark: fixed; }",
		"brand { ramp: 0.18 330; dark: fixed; inline; }",
	])("reads a dark override beside a bare word, in either order: %s", (body) => {
		// The two are parsed statement by statement, so text that declares nothing
		// must not take the option beside it down with it.
		expect(colorOf(body, "brand")).toEqual({
			color: {
				type: "generative",
				chroma: 0.18,
				hue: 330,
				parabolic: true,
				dark: { strategy: "fixed" },
			},
			codes: ["RI-1127"],
		});
	});

	it.each([
		"shiftless",
		"shift chroma abc hue 10",
		"shift bogus 1",
		"fixed please",
		"shift chroma",
	])("refuses `dark: %s`, which is no override (RI-1127)", (value) => {
		const { color, codes } = colorOf(`brand { ramp: 0.18 330; dark: ${value}; }`, "brand");
		expect(codes).toEqual(["RI-1127"]);
		expect(color).not.toHaveProperty("dark");
	});

	it("reads a `dark:` keyword in any case", () => {
		expect(colorOf("brand { ramp: 0.18 330; dark: FIXED; }", "brand").color).toMatchObject({
			dark: { strategy: "fixed" },
		});
	});

	it("reads `parabolic: true` as well as `parabolic: false`", () => {
		expect(colorOf("brand { ramp: 0.18 330; parabolic: true; }", "brand").color).toMatchObject({
			parabolic: true,
		});
		expect(colorOf("brand { ramp: 0.18 330; parabolic: false; }", "brand").color).toMatchObject({
			parabolic: false,
		});
	});

	it("is ignored on a value that is not a ramp, and says so (RI-1108)", () => {
		const { colors, warnings, codes } = parseColorBody(
			"surface { value: #ffffff; dark: fixed; }\npair { value: #fff / #111; data-theme: true; }\naccent { value: brand; dark: mirror; }",
		);
		expect(colors.surface).toEqual({ type: "explicit", value: "#ffffff" });
		expect(codes).toEqual(["RI-1108", "RI-1108", "RI-1108"]);
		expect(withCode(warnings, "RI-1108")).toEqual([
			expect.stringContaining('"surface"'),
			expect.stringContaining('"pair"'),
			expect.stringContaining('"accent"'),
		]);
	});
});

describe("@color in the theme", () => {
	it("adds a colour to the shipped palette, and keeps the rest", () => {
		const theme = themeOf(BRAND_COLOR);
		expect(ownEntries(theme, "colors")).toEqual({
			brand: { type: "generative", chroma: 0.18, hue: 330, parabolic: true },
		});
		expect(theme.colors).toMatchObject(shippedDefaults().colors);
	});

	it("replaces a shipped colour it redeclares", () => {
		expect(themeOf("@color { red: 0.17 25; }").colors.red).toEqual({
			type: "generative",
			chroma: 0.17,
			hue: 25,
			parabolic: true,
		});
	});

	it("removes a shipped colour set to initial", () => {
		const { colors } = themeOf("@color { theme: initial; brand: 0.18 330; }");
		expect(colors.theme).toBeUndefined();
		expect(colors.brand).toBeDefined();
	});
});
