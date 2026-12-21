/**
 * The scales whose rows read more than names (directives/scales.ts): `@rounded`,
 * whose prelude is the corner shape and whose `--corner-scale` option
 * compensates for it, and `@text`, whose value is a size and a line height.
 * The flat scales are one row each through every layer in flat-scales.test.ts.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";
import { ownEntries } from "./kit.js";

describe("an @rounded prelude", () => {
	it.each(["round", "scoop", "bevel", "notch", "square", "squircle"])(
		"names the shape %s",
		(shape) => {
			expect(themeOf(`@rounded ${shape};`).corner?.shape).toBe(shape);
			expect(themeOf(`@rounded ${shape.toUpperCase()};`).corner?.shape).toBe(shape);
		},
	);

	it("reads superellipse(N) as its exponent", () => {
		expect(themeOf("@rounded superellipse(2.0);").corner?.shape).toEqual({ superellipse: 2.0 });
	});

	it("names no shape when there is none, or none it knows", () => {
		expect(themeOf("@rounded;").corner).toBeNull();
		const { theme, codes } = readTheme("@rounded bogus;");
		expect(theme.corner).toBeNull();
		expect(codes).toEqual(["RI-1054"]);
	});
});

describe("@rounded in the theme", () => {
	it.each([
		["@rounded;", null],
		["@rounded squircle;", { shape: "squircle", scale: 1.6 }],
		["@rounded bevel;", { shape: "bevel", scale: 0.8 }],
		["@rounded scoop;", { shape: "scoop", scale: 1.2 }],
		["@rounded superellipse(2.5);", { shape: { superellipse: 2.5 }, scale: 1.6 }],
	])("%s sets the shape and its default compensation", (css, corner) => {
		expect(themeOf(css).corner).toEqual(corner);
	});

	it("turns a named entry into a radius, beside a shape or not", () => {
		expect(ownEntries(themeOf("@rounded { roof: 24px; }"), "radii")).toEqual({ roof: "24px" });
		const shaped = themeOf("@rounded squircle { sm: 0.125rem; }");
		expect(ownEntries(shaped, "radii")).toEqual({ sm: "0.125rem" });
		expect(shaped.corner).toMatchObject({ shape: "squircle" });
	});

	it("keeps --corner-scale an option, not a radius, and takes its last value", () => {
		// With no shape named there is nothing to scale, and no corner.
		const unshaped = themeOf("@rounded { roof: 24px; --corner-scale: 1.2; }");
		expect(ownEntries(unshaped, "radii")).toEqual({ roof: "24px" });
		expect(unshaped.corner).toBeNull();
		expect(themeOf("@rounded bevel { --corner-scale: 1.3; }").corner).toEqual({
			shape: "bevel",
			scale: 1.3,
		});
		expect(
			themeOf("@rounded squircle { --corner-scale: 1.2; --corner-scale: 1.4; }").corner?.scale,
		).toBe(1.4);
		// A later `@rounded` scales the shape an earlier one named.
		expect(themeOf("@rounded squircle;\n@rounded { --corner-scale: 1.2; }").corner?.scale).toBe(
			1.2,
		);
	});

	it("reports a --corner-scale it cannot read, and keeps the shape's default (RI-1121)", () => {
		const { theme, codes } = readTheme("@rounded squircle { --corner-scale: -1; }");
		expect(codes).toEqual(["RI-1121"]);
		expect(theme.corner?.scale).toBe(1.6);
	});

	it("reports a -- option it does not know, and defines no radius (RI-1122)", () => {
		const { theme, codes } = readTheme("@rounded { --corner-radius: 4px; }");
		expect(codes).toEqual(["RI-1122"]);
		expect(ownEntries(theme, "radii")).toEqual({});
	});

	it("reads a block as a rounded- utility, functional or static", () => {
		const theme = themeOf(
			"@rounded {\n\troof: 24px;\n\troof-minus-\\* { border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing)); }\n\tdome { border-radius: 24px; }\n}",
		);
		expect(ownEntries(theme, "radii")).toEqual({ roof: "24px" });
		expect(theme.customUtilities).toEqual([
			{
				name: "rounded-roof-minus",
				functional: true,
				body: "border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing));",
			},
			{ name: "rounded-dome", functional: false, body: "border-radius: 24px;" },
		]);
	});
});

describe("@text in the theme", () => {
	it("reads a size and a line height, split at the top-level comma", () => {
		expect(themeOf("@text { xs: 0.75rem, calc(1 / 0.75); }").text.xs).toEqual({
			fontSize: "0.75rem",
			lineHeight: "calc(1 / 0.75)",
		});
		expect(themeOf("@text { hero: clamp(2rem, 5vw, 4rem), 1.1; }").text.hero).toEqual({
			fontSize: "clamp(2rem, 5vw, 4rem)",
			lineHeight: "1.1",
		});
	});

	it("defaults the line height to 1.5 when the only commas are inside functions, or there are none", () => {
		expect(themeOf("@text { huge: 5rem; }").text.huge).toEqual({
			fontSize: "5rem",
			lineHeight: "1.5",
		});
		expect(themeOf("@text { hero: clamp(2rem, 5vw, 4rem); }").text.hero).toEqual({
			fontSize: "clamp(2rem, 5vw, 4rem)",
			lineHeight: "1.5",
		});
	});

	it("merges its blocks", () => {
		expect(
			ownEntries(themeOf("@text { md: 1rem, 1.5; }\n@text { huge: 5rem, 1; }"), "text"),
		).toEqual({
			md: { fontSize: "1rem", lineHeight: "1.5" },
			huge: { fontSize: "5rem", lineHeight: "1" },
		});
	});
});

describe("an @text entry", () => {
	it.each([
		["sm: ,1.2", "size"],
		["sm: 1rem,", "line height"],
	])("with an empty side defines nothing, and says so (RI-1056): %s", (entry, side) => {
		const read = readTheme(`@text { ${entry}; }`);
		expect(read.codes).toEqual(["RI-1056"]);
		expect(withCode(read, "RI-1056")).toEqual([expect.stringContaining(`no ${side}`)]);
		expect(read.theme.text).not.toHaveProperty("sm");
	});
});
