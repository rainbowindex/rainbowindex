/**
 * A colour token through a whole build, every reader of it held to the
 * others: what reaches `:root` for each way CSS spells a read of it, what a
 * stop reached through an alias paints and measures as, which value RI-1106
 * judges, and which colour each reader takes a name to mean. Each reader's own
 * rules are its module's suite's.
 */

import { describe, expect, it } from "vitest";
import { colorNamed, colorProperty, colorToken } from "../../src/theme/color/colors.js";
import { designTokenTree, type Token, type Tree } from "../../src/theme/tokens/design-tokens.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { resolveColorSwatch } from "../../src/theme/color/swatch.js";
import { declared, readCSS } from "../helpers/engine/compiled-css.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

/** What `cls` writes to `background-color`, or null for a class that writes none. */
function backgroundOf(cls: string, theme: ResolvedTheme): string | null {
	const values: string[] = [];
	readCSS(compileClasses([cls], theme).css).walkDecls("background-color", (decl) => {
		values.push(decl.value);
	});
	return values[0] ?? null;
}

/** Each colour variable tokens.json writes a value for, with the value. */
function tokensJsonColors(theme: ResolvedTheme): Map<string, string> {
	const found = new Map<string, string>();
	const walk = (tree: Tree<Token>): void => {
		for (const node of Object.values(tree)) {
			if (typeof node.variable !== "string") walk(node as Tree<Token>);
			else if ((node as Token).json !== null) {
				found.set((node as Token).variable, (node as Token).json?.$value ?? "");
			}
		}
	};
	walk(designTokenTree(theme).color as Tree<Token>);
	return found;
}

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

describe("which colour a name means, by reader", () => {
	// A palette whose entries shadow a special colour (`white`), both poles (a
	// pair `paper`, a ramp `ink`) and a ramp's stop (`brand-500`). Each reader
	// takes its own input: an alias source (`colorNamed`), a `--color-*`
	// variable (`colorToken`, and tokens.json, which writes the variable's light
	// form), a palette name for the editor's swatch (palette first), and a class.
	const { theme, codes } = readTheme(`
@color {
	brand: 0.18 330;
	white: 0.02 30;
	paper: #101010 / #f5f5f5;
	ink: 0.1 200;
	brand-500: #888888;
	accent: brand;
	clear: transparent;
	ref: var(--color-brand-300);
}`);
	const json = tokensJsonColors(theme);

	it("is a palette the reader takes, saying only that `white` is shadowed (RI-1124)", () => {
		expect(codes).toEqual(["RI-1124"]);
	});

	const read = (name: string) => ({
		named: colorNamed(theme.colors, name)?.from ?? null,
		token: colorToken(theme.colors, name)?.kind ?? null,
		swatch: resolveColorSwatch(theme, name)?.light.css ?? null,
		json: json.get(colorProperty(name)) ?? null,
		bg: backgroundOf(`bg-${name}`, theme),
	});

	// A ramp's swatch is its stop 500, which the editor asks for when it names no stop.
	const BRAND_500 = "oklch(0.663 0.209 329.365)";
	it.each([
		[
			"white",
			{
				named: "builtin",
				token: null,
				swatch: "oklch(0.663 0.0232 29.365)",
				json: null,
				bg: "oklch(1 0 0)",
			},
		],
		[
			"black",
			{ named: "builtin", token: null, swatch: "oklch(0 0 0)", json: null, bg: "oklch(0 0 0)" },
		],
		[
			"paper",
			{
				named: "palette",
				token: "entry",
				swatch: "#101010",
				json: "#101010",
				bg: "var(--color-paper)",
			},
		],
		[
			"ink",
			{
				named: "palette",
				token: "pole",
				swatch: "oklch(0.663 0.1129 199.365)",
				// What `:root` writes for `--color-ink`: the pole, which a ramp of
				// its name leaves alone, not the ramp's stop 500.
				json: "#000000",
				bg: "var(--color-ink)",
			},
		],
		["brand", { named: "palette", token: null, swatch: BRAND_500, json: null, bg: null }],
		[
			"brand-500",
			{
				named: "palette",
				token: "entry",
				swatch: "#888888",
				json: "#888888",
				bg: "var(--color-brand-500)",
			},
		],
		[
			"brand-300",
			{ named: null, token: "stop", swatch: null, json: "#f0a0ea", bg: "var(--color-brand-300)" },
		],
		["accent", { named: "palette", token: null, swatch: BRAND_500, json: null, bg: null }],
		[
			"accent-500",
			{ named: null, token: "stop", swatch: null, json: "#d558d0", bg: "var(--color-accent-500)" },
		],
		["clear", { named: "palette", token: null, swatch: null, json: null, bg: "transparent" }],
		["tomato", { named: "css", token: null, swatch: null, json: null, bg: null }],
		[
			"ref",
			{
				named: "palette",
				token: "entry",
				swatch: "oklch(0.809 0.1333 329.309)",
				json: "#f0a0ea",
				bg: "var(--color-ref)",
			},
		],
		["nope", { named: null, token: null, swatch: null, json: null, bg: null }],
	])("reads %s", (name, expected) => {
		expect(read(name)).toEqual(expected);
	});
});
