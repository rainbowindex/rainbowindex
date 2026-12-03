/**
 * A colour token through a whole build: what reaches `:root` for each way CSS
 * spells a read of it, what a stop reached through an alias paints and measures
 * as, and which value RI-1106 judges. The readers' own rules are
 * token-refs.test.ts, contrast.test.ts and swatch.test.ts.
 */

import { describe, expect, it } from "vitest";
import { resolveColorSwatch } from "../../src/theme/swatch.js";
import { declared } from "../helpers/compiled-css.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { themeOf } from "../helpers/theme.js";

describe("a read of a colour token", () => {
	it.each([
		["the engine's spelling", "var(--color-brand-500)"],
		["whitespace inside the call", "var( --color-brand-500 )"],
		["a line break inside the call", "var(\n\t--color-brand-500\n)"],
		["a capitalized function name", "VAR(--color-brand-500)"],
		["a fallback", "var( --color-brand-500 , red )"],
	])("reaches :root through %s", async (_spelling, read) => {
		const { css } = await compileStylesheet(`${BRAND_COLOR} .x { fill: ${read}; }`);
		expect(declared(css, "color-brand-500")).toHaveLength(1);
	});

	it.each([
		["whitespace", "var( --color-x )"],
		["a capitalized function name", "VAR(--color-x)"],
	])("keeps the variable a value reads, through %s", async (_spelling, read) => {
		const { css } = await compileStylesheet(
			`@color { x: #123456; y: ${read}; } .a { fill: var(--color-y); }`,
		);
		expect(declared(css, "color-x")).toEqual(["#123456"]);
	});

	it.each([
		[
			"a family of tokens",
			"@duration { slow: 300ms; }",
			"var( --duration-slow )",
			"--duration-slow",
		],
		["a size's line height", "@text { lg: 18px, 24px; }", "VAR(--text-lg-leading)", "--text-lg"],
		["a font slot's settings", "", "var( --font-sans )", "--font-sans"],
	])("reads %s by the same grammar", async (_family, theme, read, variable) => {
		const { css } = await compileStylesheet(`${theme} .x { --read: ${read}; }`);
		expect(declared(css, variable.slice("--".length))).toHaveLength(1);
	});

	it("does not take a comment for a read", async () => {
		const { css } = await compileStylesheet(
			`${BRAND_COLOR} /* var(--color-brand-500) */ .x { fill: red; }`,
		);
		expect(declared(css, "color-brand-500")).toEqual([]);
	});
});

describe("a declaration that writes a colour as text", () => {
	const THEME = "@color { mid: 0.1 200; }";

	it.each([
		"color: var(--color-mid-500)",
		"color : var(--color-mid-500)",
		"COLOR: var(--color-mid-500)",
		"color: var( --color-mid-500 )",
		"-webkit-text-fill-color: var(--color-mid-500)",
	])("is measured as `%s`", async (declaration) => {
		const { codes } = await compileStylesheet(`${THEME} .x { ${declaration}; }`);
		expect(codes).toContain("RI-1106");
	});

	it.each([
		"background-color: var(--color-mid-500)",
		"--color: var(--color-mid-500)",
		"/* color: var(--color-mid-500) */",
	])("is not `%s`", async (declaration) => {
		const { codes } = await compileStylesheet(`${THEME} .x { ${declaration}; }`);
		expect(codes).not.toContain("RI-1106");
	});
});

describe("a stop reached through an alias", () => {
	const THEME =
		"@color { brand: 0.1 200; accent: brand; label: accent-500; hand: var(--color-accent-500); direct: brand-500; }";

	it.each(["label", "hand", "direct"])("is measured through `%s`", async (token) => {
		const { codes } = await compileStylesheet(`${THEME} .x { color: var(--color-${token}); }`);
		expect(codes).toContain("RI-1106");
	});

	it.each(["label", "hand", "direct"])("paints the stop's swatch through `%s`", (token) => {
		const theme = themeOf(THEME);
		expect(resolveColorSwatch(theme, token)).toEqual(resolveColorSwatch(theme, "brand", 500));
	});
});

describe("a ramp stop an entry of the same name replaces", () => {
	it.each([
		["after the ramp", "@color { red: 0.1 200; red-500: #888888; }"],
		["before the ramp", "@color { red-500: #888888; red: 0.1 200; }"],
	])("is written and measured as the entry, declared %s", async (_order, theme) => {
		const { css, warnings } = await compileStylesheet(
			`${theme} .x { color: var(--color-red-500); }`,
		);
		expect(declared(css, "color-red-500")).toEqual(["#888888"]);
		// #888888 reaches 60 against paper: readable, and nothing paints the ramp's stop.
		expect(warnings.filter((message) => message.includes("Stop is unsuitable"))).toEqual([]);
	});
});

describe("the poles", () => {
	it("are written once when the palette redeclares one", async () => {
		const { css } = await compileStylesheet(
			"@color { paper: #101010 / #f5f5f5; } .x { fill: var(--color-paper); }",
		);
		expect(declared(css, "color-paper")).toEqual(["light-dark(#101010, #f5f5f5)"]);
		expect(declared(css, "color-ink")).toEqual(["light-dark(oklch(0 0 0), oklch(1 0 0))"]);
	});

	it("hold what the palette says whether or not anything reads them", async () => {
		const { css } = await compileStylesheet("@color { paper: #101010; }");
		expect(declared(css, "color-paper")).toEqual(["#101010"]);
	});

	it("keep the built-in value under a ramp of that name, which writes only stops", async () => {
		const { css } = await compileStylesheet("@color { paper: 0.1 200; }");
		expect(declared(css, "color-paper")).toEqual(["light-dark(oklch(1 0 0), oklch(0 0 0))"]);
	});

	it("keep light-dark() and both swatches under `mode: off`", async () => {
		const stylesheet = "@color dark { mode: off; } @color { surface: paper; duo: #111 / #eee; }";
		const { css } = await compileStylesheet(
			`${stylesheet} .x { fill: var(--color-surface) var(--color-duo); }`,
		);
		expect(declared(css, "color-paper")).toEqual(["light-dark(oklch(1 0 0), oklch(0 0 0))"]);
		expect(declared(css, "color-surface")).toEqual(["var(--color-paper)"]);
		expect(declared(css, "color-duo")).toEqual(["#111"]);
		const theme = themeOf(stylesheet);
		expect(resolveColorSwatch(theme, "surface")?.dark?.css).toBe("oklch(0 0 0)");
		expect(resolveColorSwatch(theme, "ink")?.dark?.css).toBe("oklch(1 0 0)");
		expect(resolveColorSwatch(theme, "duo")?.dark).toBeNull();
	});

	it("are a variable to an alias and a swatch to the editor", () => {
		const theme = themeOf("@color { surface: paper; line: white; clear: transparent; }");
		expect(resolveColorSwatch(theme, "surface")).toEqual(resolveColorSwatch(theme, "paper"));
		expect(resolveColorSwatch(theme, "line")).toEqual(resolveColorSwatch(theme, "white"));
		expect(resolveColorSwatch(theme, "line")?.dark).toBeNull();
		expect(resolveColorSwatch(theme, "clear")).toBeNull();
		expect(resolveColorSwatch(theme, "tomato")).toBeNull();
	});
});

describe("an achromatic ramp under chroma-boost", () => {
	it("stays grey, whoever declared it", async () => {
		const { css } = await compileStylesheet(
			"@color { grey: 0 0; } @color dark { chroma-boost: 0.04; } .x { fill: var(--color-grey-300) var(--color-theme-300); }",
		);
		expect(declared(css, "color-grey-300")).toEqual(declared(css, "color-theme-300"));
		expect(declared(css, "color-grey-300")[0]).toContain("oklch(0.488 0 0)");
	});
});
