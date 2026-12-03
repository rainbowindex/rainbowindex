/**
 * Colour math: the sRGB gamut (theme/color-space.ts), the CSS colour readers the
 * swatches, RI-1106 and a theme audit share (theme/color-text.ts), the hex form,
 * and the two contrast measures — APCA for the palette check (theme/apca.ts),
 * WCAG 2.x for an audit (helpers/wcag.ts).
 */

import { describe, expect, it } from "vitest";
import { rows } from "../helpers/rows.js";
import { apcaContrast, cssColorApcaY } from "../../src/theme/apca.js";
import { formatOklch, gamutSafeChroma, oklchToSrgb } from "../../src/theme/color-space.js";
import {
	cssColorToHex,
	cssColorToSrgb,
	cssColorToSrgba,
	HEX_COLOR_RE,
} from "../../src/theme/color-text.js";
import { compositeOver, wcagContrast } from "../helpers/wcag.js";

/** The APCA luminance of an achromatic OKLCH lightness. */
const greyY = (l: number): number => cssColorApcaY(formatOklch(l, 0, 0)) ?? Number.NaN;

describe("gamutSafeChroma", () => {
	it("returns 0 for 0 chroma", () => {
		expect(gamutSafeChroma(0.5, 0, 260)).toBe(0);
	});

	// A chroma the sRGB gamut holds comes back as it was asked for.
	it.each([
		["white", 1, 0, 0],
		["black", 0, 0, 0],
		["a neutral grey", 0.5, 0, 0],
		["a low chroma", 0.5, 0.01, 260],
		["a low chroma at another hue", 0.5, 0.01, 0],
	])("returns the requested chroma of %s, which is in gamut", (_what, l, c, h) => {
		expect(gamutSafeChroma(l, c, h)).toBe(c);
	});

	it("reduces an out-of-gamut chroma to one the gamut holds", () => {
		const c = gamutSafeChroma(0.5, 0.5, 260);
		expect(c).toBeLessThan(0.5);
		expect(c).toBeGreaterThan(0);
		expect(gamutSafeChroma(0.5, c, 260)).toBe(c);
	});

	it("holds less chroma near white and near black than mid-tone", () => {
		const atMid = gamutSafeChroma(0.58, 0.15, 260);
		expect(gamutSafeChroma(0.976, 0.15, 260)).toBeLessThan(atMid);
		expect(gamutSafeChroma(0.184, 0.15, 260)).toBeLessThan(atMid);
	});
});

it("formats an OKLCH value as CSS", () => {
	expect(formatOklch(0.5, 0.15, 260)).toBe("oklch(0.5 0.15 260)");
});

describe("a color function", () => {
	it("is read by its name as CSS reads a call", () => {
		expect(cssColorToSrgb("RGB(255 0 0)")).toEqual([1, 0, 0]);
		expect(cssColorToSrgb("rgb (255 0 0)")).toBeNull();
		expect(cssColorToSrgb("constructor(255 0 0)")).toBeNull();
		expect(cssColorToSrgb("rgb(calc(1) 0 0)")).toBeNull();
	});

	it("has the legacy comma form where CSS gives it one", () => {
		expect(cssColorToSrgb("rgb(255, 0, 0)")).toEqual([1, 0, 0]);
		expect(cssColorToSrgb("oklch(0.5, 0.1, 200)")).toBeNull();
		expect(cssColorToSrgb("oklch(0.5 0.1 200 / 0,5)")).toBeNull();
	});
});

describe("the hex form", () => {
	it("is anchored at white and black", () => {
		expect(cssColorToHex("oklch(1 0 0)")).toBe("#ffffff");
		expect(cssColorToHex("oklch(0 0 0)")).toBe("#000000");
		expect(oklchToSrgb(1, 0, 0).map((c) => Math.round(c * 255))).toEqual([255, 255, 255]);
	});

	it("reads every shape a colour definition takes, and nothing it cannot", () => {
		expect(cssColorToHex("#ff8800")).toBe("#ff8800");
		expect(cssColorToHex("#f80")).toBe("#ff8800");
		expect(cssColorToHex("oklch(1 0 0)")).toBe("#ffffff");
		expect(cssColorToHex("oklch(100% 0 0)")).toBe("#ffffff");
		expect(cssColorToHex("oklch(0.7 0.1 200 / 50%)")).not.toBeNull();
		expect(cssColorToHex("rebeccapurple")).toBeNull();
	});

	it("is read by one pattern", () => {
		for (const hex of ["#fff", "#ffff", "#ffffff", "#ffffffff"]) {
			expect(HEX_COLOR_RE.test(hex), hex).toBe(true);
		}
		for (const hex of ["#ff", "#fffff", "fff", "#ggg"]) {
			expect(HEX_COLOR_RE.test(hex), hex).toBe(false);
		}
	});
});

/**
 * The one parser both the editor's swatches and RI-1106 read a theme value
 * through. It read a hex and an `oklch()` only, so it was blind to two thirds of
 * the shipped `themes/neutral.css` — 71 of its 108 colour sides are written as
 * `rgb()`/`rgba()` or `hsl()`/`hsla()`, and the check had nothing to say about
 * any of them.
 */
describe("cssColorToSrgb", () => {
	const srgb = (css: string) => cssColorToSrgb(css)?.map((c) => Math.round(c * 255));

	/** One test per value: the 8-bit sRGB it reads as. */
	const reads = (table: readonly (readonly [string, readonly number[]])[]) =>
		rows(table, (css, rgb) => {
			expect(srgb(css)).toEqual(rgb);
		});

	describe("reads rgb() and hsl() in both syntaxes, with the alpha dropped", () => {
		// Two hues a round trip can be checked against by hand: 0° is pure red at
		// full saturation, 214° the theme's `info`.
		reads([
			["rgb(16 185 129)", [16, 185, 129]],
			["rgb(16, 185, 129)", [16, 185, 129]],
			["rgba(16, 185, 129, 0.1)", [16, 185, 129]],
			["rgb(16 185 129 / 10%)", [16, 185, 129]],
			["rgb(100% 0% 50%)", [255, 0, 128]],
			["hsl(0 100% 50%)", [255, 0, 0]],
			["hsl(0, 100%, 50%)", [255, 0, 0]],
			["hsla(0, 100%, 50%, 0.3)", [255, 0, 0]],
			["hsl(214 72% 77%)", [154, 191, 239]],
			["hsl(40 68% 54% / 0.3)", [217, 164, 58]],
		]);
	});

	describe("reads a plain number in hsl()'s saturation and lightness as the percentage CSS reads it", () => {
		// CSS Color 4 accepts `<number>` there and means the same percentage, which
		// is how lightningcss — the repo's own parse oracle — reads it. Reading the
		// number as a 0–1 fraction instead made `hsl(4 82 75)` white and
		// `hsl(120 0.5 0.5)` a mid green, so RI-1106 both missed a real failure and
		// invented one for a near-black value.
		reads([
			["hsl(4 82 75)", [244, 146, 139]],
			["hsl(4 82% 75%)", [244, 146, 139]],
			["hsl(0 0 68)", [173, 173, 173]],
			["hsl(120 0.5 0.5)", [1, 1, 1]],
			["hsla(0, 100, 50, 0.3)", [255, 0, 0]],
		]);
	});

	describe("reads every angle unit a hue may be written in", () => {
		reads([
			["hsl(0deg 100% 50%)", [255, 0, 0]],
			["hsl(0rad 100% 50%)", [255, 0, 0]],
			["hsl(0grad 100% 50%)", [255, 0, 0]],
			["hsl(1turn 100% 50%)", [255, 0, 0]],
			["hsl(120deg 100% 50%)", [0, 255, 0]],
			["hsl(0.5turn 100% 50%)", [0, 255, 255]],
			// A negative hue wraps, as CSS wraps it.
			["hsl(-120 100% 50%)", [0, 0, 255]],
		]);
	});

	it("still keeps the hex and oklch() readings", () => {
		expect(srgb("#10b981")).toEqual([16, 185, 129]);
		expect(srgb("#fff")).toEqual([255, 255, 255]);
		expect(cssColorToSrgb("oklch(1 0 0)")?.every((c) => c > 0.99)).toBe(true);
	});

	it("says nothing rather than something wrong about a value it cannot read", () => {
		// The promise the callers depend on: null means "no opinion", so a value
		// this cannot measure raises no warning instead of a wrong one.
		for (const css of [
			"tomato",
			"currentcolor",
			"var(--color-brand)",
			"color-mix(in oklab, red 50%, blue)",
			"light-dark(white, black)",
			"rgb(none 185 129)",
			"rgb(16 185)",
			"rgb(var(--rgb))",
			// CSS has no fourth space-separated component: lightningcss rejects this
			// as invalid, so reading it as the colour its first three spell would be
			// a measurement of a declaration the browser drops.
			"rgb(16 185 129 10)",
			"hsl(4 82% 75% 0.5)",
			"rgb(16 185 129 /)",
			"hsl(4 82%)",
			"hsl(4deg 82% 75% 0.5 extra)",
			"hsl(calc(4deg) 82% 75%)",
			"hsl(4 82% none)",
		]) {
			expect(cssColorToSrgb(css), css).toBeNull();
		}
	});
});

/**
 * A colour with the alpha it is painted at, laid over what is under it, and
 * measured against it by WCAG 2.x — the readers a theme audit takes the colours
 * of its roles through, beside the alpha-free parse the swatches and RI-1106
 * read.
 */
describe("cssColorToSrgba", () => {
	it("is cssColorToSrgb with the alpha every notation writes", () => {
		const cases: Array<[string, number]> = [
			["rgb(255 0 0)", 1],
			["rgb(255 0 0 / 0.5)", 0.5],
			["rgb(255 0 0 / 25%)", 0.25],
			["rgba(255, 0, 0, 0.4)", 0.4],
			["hsl(0 100% 50% / 30%)", 0.3],
			["oklch(0.7 0.1 30 / 0.6)", 0.6],
			["oklch(0.7 0.1 30)", 1],
			["#ff000080", 0x80 / 255],
			["#f008", 0x88 / 255],
			["#ff0000", 1],
		];
		for (const [css, alpha] of cases) {
			const read = cssColorToSrgba(css);
			expect(read?.slice(0, 3), css).toEqual(cssColorToSrgb(css));
			expect(read?.[3], css).toBeCloseTo(alpha, 10);
		}
	});

	it("reads no colour whose alpha it cannot read, where the alpha-free parse still reads one", () => {
		for (const css of ["rgb(255 0 0 / none)", "hsl(0 100% 50% / half)"]) {
			expect(cssColorToSrgba(css), css).toBeNull();
			expect(cssColorToSrgb(css), css).not.toBeNull();
		}
		expect(cssColorToSrgba("red")).toBeNull();
	});
});

describe("compositeOver", () => {
	const white = [1, 1, 1, 1] as const;

	it("lays a translucent colour over an opaque one, opaque", () => {
		const [r, g, b, a] = compositeOver([0, 0, 0, 0.25], white);
		expect([r, g, b]).toEqual([0.75, 0.75, 0.75]);
		expect(a).toBe(1);
	});

	it("is the top colour when it is opaque, and the one below when it is clear", () => {
		expect(compositeOver([0.2, 0.4, 0.6, 1], white)).toEqual([0.2, 0.4, 0.6, 1]);
		expect(compositeOver([0.2, 0.4, 0.6, 0], white)).toEqual(white);
	});
});

describe("wcagContrast", () => {
	it("is 21 between black and white and 1 between a colour and itself, either way round", () => {
		expect(wcagContrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21, 10);
		expect(wcagContrast([1, 1, 1], [0, 0, 0])).toBeCloseTo(21, 10);
		expect(wcagContrast([0.5, 0.2, 0.9], [0.5, 0.2, 0.9])).toBe(1);
	});

	it("puts #767676 on white at the 4.5:1 line", () => {
		const grey = cssColorToSrgb("#767676") ?? [];
		expect(wcagContrast(grey, [1, 1, 1])).toBeCloseTo(4.54, 2);
	});
});

describe("cssColorApcaY", () => {
	it("is close to 1 for white and 0 for black, and grows with the lightness", () => {
		expect(greyY(1)).toBeCloseTo(1, 2);
		expect(greyY(0)).toBeCloseTo(0, 2);
		expect(greyY(0.8)).toBeGreaterThan(greyY(0.3));
	});
});

describe("apcaContrast", () => {
	const y = greyY;

	it("is near +106 for black text on white", () => {
		// The APCA peak for the most contrast (the Myndex reference).
		const lc = apcaContrast(y(0), y(1));
		expect(lc).toBeGreaterThan(100);
		expect(lc).toBeLessThan(112);
	});

	it("is near −108 for white text on black", () => {
		const lc = apcaContrast(y(1), y(0));
		expect(lc).toBeLessThan(-100);
		expect(lc).toBeGreaterThan(-112);
	});

	it("is 0 for two identical colours", () => {
		expect(apcaContrast(y(0.5), y(0.5))).toBe(0);
	});

	it("flips its sign with the polarity", () => {
		expect(apcaContrast(y(0.2), y(0.8))).toBeGreaterThan(0);
		expect(apcaContrast(y(0.8), y(0.2))).toBeLessThan(0);
	});

	it("is 0 for a pair below the low clip", () => {
		expect(apcaContrast(y(0.5), y(0.51))).toBe(0);
		expect(apcaContrast(y(0.51), y(0.5))).toBe(0);
	});
});
