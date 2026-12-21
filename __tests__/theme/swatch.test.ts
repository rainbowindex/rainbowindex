/**
 * What an editor paints for a theme's colours (theme/color/swatch.ts): each
 * the value the emitted variable resolves to, read through the resolution the
 * contrast check reads (theme/color/color-value.ts).
 */

import { describe, expect, test } from "vitest";
import { resolveColorName } from "../../src/theme/color/color-value.js";
import { appearances } from "../../src/theme/color/appearances.js";
import { resolveColorSwatch } from "../../src/theme/color/swatch.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

const theme = themeOf(`
@color {
	brand: 0.18 330;
	accent: oklch(0.72 0.21 330);
	mark: #ff8800;
	surface: oklch(0.98 0.01 260) / oklch(0.15 0.01 260);
	primary: brand;
}
`);

describe("resolveColorSwatch", () => {
	test("generative colors match the emitted CSS variables exactly", () => {
		expect(theme.colors.brand.type).toBe("generative");
		const swatch = resolveColorSwatch(theme, "brand", 500);
		expect(swatch).not.toBeNull();
		// The emitted variable is `--color-brand-500: light-dark(<light>, <dark>);`
		const sides = appearances(theme.colors.brand, 500, theme.darkConfig);
		expect(swatch?.light.css).toBe(sides?.light);
		expect(swatch?.dark?.css).toBe(sides?.dark);
		expect(swatch?.light.hex).toMatch(/^#[0-9a-f]{6}$/);
		expect(swatch?.dark?.hex).toMatch(/^#[0-9a-f]{6}$/);
	});

	test("stops darken as the suffix grows", () => {
		const s100 = resolveColorSwatch(theme, "brand", 100);
		const s900 = resolveColorSwatch(theme, "brand", 900);
		expect(s100?.light.css).not.toBe(s900?.light.css);
	});

	test("explicit and hex colors pass through with conversion", () => {
		expect(resolveColorSwatch(theme, "accent")).toEqual({
			light: { css: "oklch(0.72 0.21 330)", hex: expect.stringMatching(/^#[0-9a-f]{6}$/) },
			dark: null,
		});
		expect(resolveColorSwatch(theme, "mark")?.light.hex).toBe("#ff8800");
	});

	test("pairs carry both modes", () => {
		const swatch = resolveColorSwatch(theme, "surface");
		expect(swatch?.light.css).toBe("oklch(0.98 0.01 260)");
		expect(swatch?.dark?.css).toBe("oklch(0.15 0.01 260)");
	});

	test("aliases resolve to their source palette", () => {
		expect(resolveColorSwatch(theme, "primary", 500)).toEqual(
			resolveColorSwatch(theme, "brand", 500),
		);
	});

	test("semantic paper/ink and unknown names", () => {
		expect(resolveColorSwatch(theme, "paper")?.light.hex).toBe("#ffffff");
		expect(resolveColorSwatch(theme, "ink")?.dark?.hex).toBe("#ffffff");
		expect(resolveColorSwatch(theme, "nope")).toBeNull();
	});

	test("dark mode off drops the dark swatch", () => {
		const offTheme = themeOf(`${BRAND_COLOR}@color dark { mode: off; }\n`);
		expect(resolveColorSwatch(offTheme, "brand", 500)?.dark).toBeNull();
	});

	test("dark mode off drops the pair's dark side too", () => {
		const offTheme = themeOf(`
@color { surface: oklch(0.98 0.01 260) / oklch(0.15 0.01 260); }
@color dark { mode: off; }
`);
		const swatch = resolveColorSwatch(offTheme, "surface");
		expect(swatch?.light.css).toBe("oklch(0.98 0.01 260)");
		expect(swatch?.dark).toBeNull();
	});

	test("follows a stop reference, as the contrast check does", () => {
		// One resolution for both readers. The swatch followed aliases only, so it
		// stopped at the `var(--color-grey-450)` that `paper: grey-450` is stored as
		// and painted nothing — while the APCA check followed the reference and
		// measured stop 450. The token's own docstring promised the two could never
		// read one value differently; now they cannot.
		const { theme: refTheme, codes } = readTheme(`
@color {
	grey: 0.02 250;
	accent: 0.2 30;
	paper: grey-450;
	brand: var(--color-accent);
	via: paper;
}
`);
		// `brand` names a ramp with no stop, which the theme says; the swatch
		// reads it as the ramp's 500.
		expect(codes).toEqual(["RI-1109"]);
		expect(resolveColorSwatch(refTheme, "paper")).toEqual(
			resolveColorSwatch(refTheme, "grey", 450),
		);
		// A hand-written variable reference is the same shape, and so is a chain.
		expect(resolveColorSwatch(refTheme, "brand")).toEqual(
			resolveColorSwatch(refTheme, "accent", 500),
		);
		expect(resolveColorSwatch(refTheme, "via")).toEqual(resolveColorSwatch(refTheme, "paper"));
		// The swatch is a color, not a variable: an editor can paint it.
		expect(resolveColorSwatch(refTheme, "paper")?.light.hex).toMatch(/^#[0-9a-f]{6}$/);

		// And it is the value the emitted variable resolves to — `--color-paper` is
		// `var(--color-grey-450)`, whose own light/dark sides are these.
		const sides = appearances(refTheme.colors.grey, 450, refTheme.darkConfig);
		const swatch = resolveColorSwatch(refTheme, "paper");
		expect(swatch?.light.css).toBe(sides?.light);
		expect(swatch?.dark?.css).toBe(sides?.dark);
	});

	test("the swatch and the APCA check measure the same color", () => {
		// The defect in one sentence: for `paper: grey-450` the check measured the
		// stop and the editor painted nothing. Both now read the stop.
		const refTheme = themeOf("@color { grey: 0.02 250; paper: grey-450; }");
		expect(resolveColorName(refTheme.colors, "paper")).toEqual({
			stop: 450,
			ramp: "grey",
			def: refTheme.colors.grey,
		});
	});

	test("a stop reference reads a name the directives accept, ASCII or not", () => {
		// One name grammar: the reference is read with the characters `@color`
		// accepts for a key, so `var(--color-café-450)` is stop 450 of `café`
		// here as it is to the token scan and to `--theme()`. (The bare `café-450`
		// spelling is the directive's own value grammar, which reads a stop
		// reference with the same name characters.)
		const refTheme = themeOf("@color { café: 0.02 250; paper: var(--color-café-450); }");
		expect(resolveColorName(refTheme.colors, "paper")).toMatchObject({ stop: 450, ramp: "café" });
		expect(resolveColorSwatch(refTheme, "paper")?.light.css).toMatch(/^oklch\(/);
	});

	test("a chain of references that returns to a name ends nowhere", () => {
		const cyclic = themeOf("@color { a: var(--color-b); b: var(--color-c); c: var(--color-a); }");
		expect(resolveColorName(cyclic.colors, "a")).toBeNull();
		expect(resolveColorSwatch(cyclic, "a")).toBeNull();
	});

	test("a user-defined palette wins over the semantic fallback", () => {
		// The resolver accepts white/paper/… as regular color names and emits
		// --color-white-* stops from the user's palette; the swatch must
		// mirror those variables, not the fixed semantic values.
		const { theme: userTheme, codes } = readTheme("@color { white: 0.02 30; }");
		// The theme says the `bg-white` utility still wins over the entry; its
		// variables are written all the same, and the swatch is theirs.
		expect(codes).toEqual(["RI-1124"]);
		const swatch = resolveColorSwatch(userTheme, "white", 300);
		expect(swatch?.light.hex).not.toBe("#ffffff");
		expect(swatch?.light.css).toMatch(/^oklch\(/);
		expect(swatch?.dark).not.toBeNull();
		// The semantic fallback still applies when the theme doesn't define it.
		expect(resolveColorSwatch(theme, "white")?.light.hex).toBe("#ffffff");
	});
});

describe("resolveColorSwatch through an alias to a special color", () => {
	test("shows the special color's swatch, and none for a keyword or a CSS colour", () => {
		const aliased = themeOf(
			"@color { surface: paper; line: white; chain: surface; clear: transparent; }",
		);
		const paper = resolveColorSwatch(aliased, "paper");
		expect(paper).not.toBeNull();
		expect(resolveColorSwatch(aliased, "surface")).toEqual(paper);
		expect(resolveColorSwatch(aliased, "chain")).toEqual(paper);
		expect(resolveColorSwatch(aliased, "line")).toEqual(resolveColorSwatch(aliased, "white"));
		expect(resolveColorSwatch(aliased, "line")?.dark).toBeNull();
		expect(resolveColorSwatch(aliased, "clear")).toBeNull();
		expect(resolveColorSwatch(aliased, "tomato")).toBeNull();
	});
});
