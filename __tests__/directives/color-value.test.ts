/**
 * An `@color` value (directives/color-entry-value.ts): what an entry's value
 * reads as — a ramp, an explicit colour, a light/dark pair, an alias, a
 * keyword — and what a colour name inside a value refers to, in any script
 * and for the special colours.
 *
 * Most cases read one body on its own (helpers/engine/directive-bodies.ts), as the
 * resolver reads it; the ones about the theme or about what a build writes
 * read the whole stylesheet.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { colorOf, parseColorBody } from "../helpers/engine/directive-bodies.js";
import { colorMix, colorVar } from "../helpers/fixtures/emitted.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { themeOf } from "../helpers/engine/theme.js";

describe("an @color value", () => {
	it.each([
		[
			"chroma and hue, a ramp",
			"brand: 0.18 330;",
			{ type: "generative", chroma: 0.18, hue: 330, parabolic: true },
		],
		["a 3-digit hex", "brand: #abc;", { type: "explicit", value: "#abc" }],
		["a 4-digit hex", "brand: #fff8;", { type: "explicit", value: "#fff8" }],
		["a 6-digit hex", "brand: #ff5500;", { type: "explicit", value: "#ff5500" }],
		["an 8-digit hex", "brand: #ff550080;", { type: "explicit", value: "#ff550080" }],
		[
			"a hex pair",
			"brand: #ffffff / #111111;",
			{ type: "pair", light: "#ffffff", dark: "#111111" },
		],
		[
			"light-dark() as a pair",
			"brand: light-dark(oklch(0.98 0.01 260), oklch(0.15 0.01 260));",
			{ type: "pair", light: "oklch(0.98 0.01 260)", dark: "oklch(0.15 0.01 260)" },
		],
		[
			"light-dark() around nested parentheses",
			"brand: light-dark(rgb(0 0 0 / 0.1), rgb(255 255 255 / 0.1));",
			{ type: "pair", light: "rgb(0 0 0 / 0.1)", dark: "rgb(255 255 255 / 0.1)" },
		],
		[
			"light-dark() in any case",
			"brand: Light-Dark(white, black);",
			{ type: "pair", light: "oklch(1 0 0)", dark: "oklch(0 0 0)" },
		],
		[
			"a native alpha slash, which is not a pair's",
			"brand: oklch(0.98 0.01 260 / 0.5) / oklch(0.15 0.01 260);",
			{ type: "pair", light: "oklch(0.98 0.01 260 / 0.5)", dark: "oklch(0.15 0.01 260)" },
		],
		[
			"a stop of another colour",
			"brand: theme-700;",
			{ type: "explicit", value: colorVar("theme-700") },
		],
		[
			"a stop on either half of a pair",
			"brand: theme-700 / theme-300;",
			{ type: "pair", light: colorVar("theme-700"), dark: colorVar("theme-300") },
		],
		[
			"a stop on either half of light-dark()",
			"brand: light-dark(theme-700, theme-300);",
			{ type: "pair", light: colorVar("theme-700"), dark: colorVar("theme-300") },
		],
		[
			"a stop with an /alpha, as a mix",
			"brand: theme-282/52;",
			{ type: "explicit", value: colorMix(colorVar("theme-282"), "52%") },
		],
		[
			"a fractional /alpha, as a percentage",
			"brand: theme-282/0.4;",
			{ type: "explicit", value: colorMix(colorVar("theme-282"), "40%") },
		],
		[
			// `50.` is 50% after a class name's slash; it was read here as the dark
			// half of a pair, which no colour is.
			"any /alpha a class name can spell, `50.` among them",
			"brand: theme-500/50.;",
			{ type: "explicit", value: colorMix(colorVar("theme-500"), "50%") },
		],
		[
			"an /alpha on each side of a pair",
			"brand: theme-282/52 / theme-344/52;",
			{
				type: "pair",
				light: colorMix(colorVar("theme-282"), "52%"),
				dark: colorMix(colorVar("theme-344"), "52%"),
			},
		],
		[
			// A bare name only ever reads as a name; emitted as the literal text —
			// `color-mix(in oklab, surface 50%, transparent)` — it was invalid at
			// computed-value time and warned about nothing.
			"a bare name with an /alpha, as a reference",
			"brand: surface/50;",
			{ type: "explicit", value: colorMix(colorVar("surface"), "50%") },
		],
		[
			"bare names on both halves of a pair, as references",
			"brand: surface / raised;",
			{ type: "pair", light: colorVar("surface"), dark: colorVar("raised") },
		],
		[
			"bare names inside light-dark(), as references",
			"brand: light-dark(surface, raised);",
			{ type: "pair", light: colorVar("surface"), dark: colorVar("raised") },
		],
		[
			// The carve-out the expansion has to respect: this shape is the alias
			// spelling, and an explicit var() would break aliasing.
			"a bare name with nothing else, as an alias",
			"brand: accent;",
			{ type: "alias", source: "accent" },
		],
		[
			"a stop number no ramp has, as an alias",
			"brand: accent-99999;",
			{ type: "alias", source: "accent-99999" },
		],
		[
			"a keyword with an /alpha, mixed",
			"brand: transparent/50;",
			{ type: "explicit", value: colorMix("transparent", "50%") },
		],
		[
			"keywords on either half of a pair, as written",
			"brand: transparent / currentColor;",
			{ type: "pair", light: "transparent", dark: "currentColor" },
		],
	])("reads %s", (_reading, body, expected) => {
		expect(colorOf(body, "brand")).toEqual({ color: expected, codes: [] });
	});

	it("reads every CSS colour function, in any case", () => {
		const { colors, codes } = parseColorBody(
			"overlay: rgba(0, 0, 0, 0.5);\ntint: hsla(210, 40%, 50%, 0.3);\ndim: RGB(0 0 0);\nmix: Color-Mix(in oklab, red, blue);\ncmyk: device-cmyk(0 0 0 1);\ncontrast: contrast-color(red);",
		);
		expect(codes).toEqual([]);
		expect(colors).toEqual({
			overlay: { type: "explicit", value: "rgba(0, 0, 0, 0.5)" },
			tint: { type: "explicit", value: "hsla(210, 40%, 50%, 0.3)" },
			dim: { type: "explicit", value: "RGB(0 0 0)" },
			mix: { type: "explicit", value: "Color-Mix(in oklab, red, blue)" },
			cmyk: { type: "explicit", value: "device-cmyk(0 0 0 1)" },
			contrast: { type: "explicit", value: "contrast-color(red)" },
		});
	});

	it("reads the CSS colour keywords in any case, as keywords rather than aliases", () => {
		// Tailwind's own theme writes `currentcolor`.
		expect(parseColorBody("ink: currentcolor;\nclear: TRANSPARENT;\nsame: Inherit;")).toEqual({
			colors: {
				ink: { type: "keyword", value: "currentcolor" },
				clear: { type: "keyword", value: "TRANSPARENT" },
				same: { type: "keyword", value: "Inherit" },
			},
			removals: [],
			warnings: [],
			codes: [],
		});
	});

	it("splits a pair at a top-level slash, never at one inside a string or a function", () => {
		// The value used to be walked by hand, brace-aware but not string-aware,
		// so a slash in a string was split inside the string. The lexer's split
		// reads strings as CSS does. (This case was `url("a/b") / red`, a pair
		// whose light half is no colour: a half is read as a whole value is now,
		// and that one is RI-1101 below.)
		const { colors, codes } = parseColorBody(
			'x: var(--x, "a/b") / red;\ny: rgb(0 0 0 / 50%) / oklch(1 0 0 / 0.5);\nz: theme-282/52 / theme-344/52;',
		);
		expect(codes).toEqual([]);
		expect(colors.x).toEqual({ type: "pair", light: 'var(--x, "a/b")', dark: "red" });
		expect(colors.y).toEqual({
			type: "pair",
			light: "rgb(0 0 0 / 50%)",
			dark: "oklch(1 0 0 / 0.5)",
		});
		expect(colors.z).toEqual(parseColorBody("z: theme-282/52/theme-344/52;").colors.z);
	});

	it.each([
		["#zzz", "#zzz / #yyy"],
		["#zzz", "#fff / #zzz"],
		["foo(1)", "foo(1) / bar(2)"],
		['url("a/b")', 'url("a/b") / red'],
		["#zzz", "light-dark(#zzz, red)"],
		["foo(1)", "light-dark(red, foo(1))"],
	])("refuses a half that is no colour, as it refuses %s whole (RI-1101): %s", (whole, value) => {
		// Each half went through a laxer reader than a whole value — anything but
		// a bare name was CSS text — so `#zzz / #yyy` was a pair, with no word,
		// while `#zzz` was RI-1101.
		expect(parseColorBody(`x: ${whole};`)).toMatchObject({ colors: {}, codes: ["RI-1101"] });
		expect(parseColorBody(`x: ${value};`)).toMatchObject({ colors: {}, codes: ["RI-1101"] });
	});

	it("refuses a ramp as a half, which names a palette and no one colour (RI-1101)", () => {
		expect(parseColorBody("x: 0.18 330 / red;")).toMatchObject({ colors: {}, codes: ["RI-1101"] });
	});

	it("reads an /alpha after a colour function as it reads one after a half", () => {
		// The whole value took a function with its `/alpha` as the function's own
		// text, `oklch(…)/50`, which is no colour; a half mixed it.
		const mix = colorMix("oklch(0.5 0.1 30)", "50%");
		expect(colorOf("brand: oklch(0.5 0.1 30)/50;", "brand")).toEqual({
			color: { type: "explicit", value: mix },
			codes: [],
		});
		expect(colorOf("brand: oklch(0.5 0.1 30)/50 / red;", "brand")).toEqual({
			color: { type: "pair", light: mix, dark: "red" },
			codes: [],
		});
	});

	it("is left as written inside a colour function the author wrote", () => {
		// `color-mix(in oklab, var(--color-tomato) 50%, white)` had its variable
		// replaced by the CSS colour `tomato` when no `@color` named it. A bare
		// name, or the variable written alone, is still read.
		const { colors } = themeOf(
			"@color { mix: color-mix(in oklab, var(--color-tomato) 50%, white); bare: tomato / red; whole: var(--color-tomato) / red; }",
		);
		expect(colors.mix).toEqual({
			type: "explicit",
			value: "color-mix(in oklab, var(--color-tomato) 50%, white)",
		});
		expect(colors.bare).toEqual({ type: "pair", light: "tomato", dark: "red" });
		expect(colors.whole).toEqual({ type: "pair", light: "tomato", dark: "red" });
	});

	it("reads its body's comments as nothing", () => {
		expect(
			parseColorBody(
				"\n\t/* palette */\n\tbrand: 0.18 330;\n\t/* remove old */\n\tstorm: initial;\n",
			),
		).toMatchObject({
			colors: { brand: { type: "generative", chroma: 0.18, hue: 330, parabolic: true } },
			removals: [{ key: "storm", written: "storm" }],
			codes: [],
		});
	});

	it("skips a fragment with no colon, and the entries after it still read (RI-1035)", () => {
		const { colors, warnings, codes } = parseColorBody("brand 0.18 330; accent: 0.2 100;");
		expect(colors).toEqual({
			accent: { type: "generative", chroma: 0.2, hue: 100, parabolic: true },
		});
		expect(codes).toEqual(["RI-1035"]);
		expect(withCode(warnings, "RI-1035")).toEqual([
			expect.stringContaining('@color holds "brand 0.18 330" with no key and value'),
		]);
	});

	it("still refuses a value that is not a name a key could be", () => {
		// The name grammar is the key grammar: punctuation is not a name, so a
		// value that is not a colour is reported rather than aliased.
		const { colors, codes } = parseColorBody("x: 0.02 250; y: x!;");
		expect(colors.y).toBeUndefined();
		expect(codes).toEqual(["RI-1101"]);
	});

	it("refuses words that are neither a colour nor one name (RI-1101)", () => {
		// One word is the alias spelling; several are no value at all.
		expect(parseColorBody("brand: not a color;")).toMatchObject({
			colors: {},
			codes: ["RI-1101"],
		});
	});
});

describe("a non-ASCII colour name in a value", () => {
	// `café` is a key `@color` accepts (css/names.ts), so `café-450`, `café` and
	// `café/50` in a value are references to it — read with `\w`, which admits
	// ASCII alone, `paper: café-450` defined nothing while
	// `paper: var(--color-café-450)` worked.

	it.each([
		[
			"a stop",
			"café: 0.02 250; paper: café-450;",
			"paper",
			{ type: "explicit", value: colorVar("café-450") },
		],
		[
			"a stop, in every script a key may be written in",
			"ふわっ: 0.02 250; mist: ふわっ-100;",
			"mist",
			{ type: "explicit", value: colorVar("ふわっ-100") },
		],
		["an alias", "café: 0.02 250; accent: café;", "accent", { type: "alias", source: "café" }],
		[
			"an /alpha",
			"café: 0.02 250; tint: café/50;",
			"tint",
			{ type: "explicit", value: colorMix(colorVar("café"), "50%") },
		],
		[
			"either side of a pair",
			"café: 0.02 250; surface: café-100 / café-900;",
			"surface",
			{ type: "pair", light: colorVar("café-100"), dark: colorVar("café-900") },
		],
	])("reads as %s", (_as, body, name, expected) => {
		expect(colorOf(body, name)).toEqual({ color: expected, codes: [] });
	});

	it("reads the same as its ASCII spelling", () => {
		const ascii = parseColorBody("cafe: 0.02 250; paper: cafe-450; accent: cafe; tint: cafe/50;");
		const accented = parseColorBody(
			"café: 0.02 250; paper: café-450; accent: café; tint: café/50;",
		);
		const respelled = JSON.parse(JSON.stringify(accented.colors).replaceAll("café", "cafe"));
		expect(respelled).toEqual(ascii.colors);
	});
});

describe("a special colour name inside a value", () => {
	it("is inlined, as bg-white/50 inlines it, since only paper and ink have variables", () => {
		expect(
			parseColorBody("line: white/50;\nduo: black / white;\nsoft: current/25;\nsheet: paper/80;")
				.colors,
		).toEqual({
			line: { type: "explicit", value: colorMix("oklch(1 0 0)", "50%") },
			duo: { type: "pair", light: "oklch(0 0 0)", dark: "oklch(1 0 0)" },
			soft: { type: "explicit", value: colorMix("currentColor", "25%") },
			sheet: { type: "explicit", value: colorMix(colorVar("paper"), "80%") },
		});
	});

	it("compiles with no dangling variable", async () => {
		const compiled = await compileStylesheet(
			entry("@color { line: white/50; duo: black / white; }"),
			["bg-line", "bg-duo"],
		);
		expect(compiled.codes).toEqual([]);
		expect(compiled.css).not.toContain("--color-white");
		expect(compiled.css).not.toContain("--color-black");
	});

	// A CSS-wide keyword is not a `<color>`, so nothing may wrap it: the token
	// used to be declared as `color-mix(in oklab, inherit 50%, transparent)`,
	// which is invalid CSS, and every rule reading the variable lost its
	// declaration. The keyword is the whole value, with the modifier or without.
	it("keeps a CSS-wide keyword unwrapped, alpha or no alpha", () => {
		// `inherit` is the one CSS-wide keyword `@color` has a value for; the
		// others are not colour names here and read as an alias of a name nothing
		// declares, which is a separate question.
		expect(parseColorBody("a: inherit;\nb: inherit/50;\nc: inherit / 25;").colors).toEqual({
			a: { type: "keyword", value: "inherit" },
			b: { type: "explicit", value: "inherit" },
			c: { type: "explicit", value: "inherit" },
		});
	});
});
