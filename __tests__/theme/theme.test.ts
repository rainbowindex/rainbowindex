/**
 * What a theme is before any directive runs (theme/defaults.ts): the colour
 * palette and the spacing base, and no named scale; dark mode and the
 * preflight at their defaults, and nothing else settled.
 */

import { describe, expect, it } from "vitest";
import { resolveDirectives } from "../../src/directives/resolver.js";
import { defaultTheme } from "../../src/theme/defaults.js";
import { DEFAULT_COLORS } from "../../src/theme/colors.js";
import { splitColorStop } from "../../src/vocabulary/colors.js";
import { DEFAULT_DARK_CONFIG } from "../../src/theme/dark-mode.js";
import { DEFAULT_PREFLIGHT } from "../../src/theme/preflight.js";
import { rows } from "../helpers/rows.js";
import { NEUTRAL } from "../helpers/fixture-colors.js";

describe("splitColorStop", () => {
	it("reads a stop from 1 to 999", () => {
		expect(splitColorStop("grey-1")).toEqual(["grey", 1]);
		expect(splitColorStop("grey-276")).toEqual(["grey", 276]);
		expect(splitColorStop("grey-999")).toEqual(["grey", 999]);
		expect(splitColorStop("card-2x-100")).toEqual(["card-2x", 100]);
	});

	it("reads no stop from 0, 1000, a leading zero or a name with no number", () => {
		// The poles are paper and ink, and a stop is written without a leading
		// zero, as the class grammar reads it (vocabulary/colors.ts).
		for (const name of [
			"grey-0",
			"grey-1000",
			"grey-0450",
			"grey-5e2",
			"grey-50.5",
			"grey",
			"-500",
			// The palette is a CSS name, what `@color` admits as a key.
			"a.b-500",
		]) {
			expect(splitColorStop(name)).toBeNull();
		}
	});
});

describe("DEFAULT_COLORS", () => {
	it("ships only the achromatic theme palette", () => {
		// Semantic/tonal palettes are no longer bundled — a project declares the
		// colors it needs with @color directives.
		expect(Object.keys(DEFAULT_COLORS)).toEqual(["theme"]);
	});

	it("theme is a generative, zero-chroma neutral: the suites' NEUTRAL", () => {
		expect(DEFAULT_COLORS["theme"]).toEqual(NEUTRAL);
	});
});

describe("the scales defaultTheme() starts with", () => {
	const start = defaultTheme();

	// Every field of the theme ships empty — every token comes from a directive —
	// but the two defaults, so a field a theme gains is held to it on the day it
	// lands. That no class answers a token a bare theme lacks is
	// no-default-scales.test.ts's, end to end.
	describe("ships no named scale", () => {
		rows(
			Object.entries(start),
			(_field, value) => {
				expect(Object.keys(value as object)).toEqual([]);
			},
			{
				spacing: "the spacing base ships (below)",
				colors: "the achromatic palette ships (below)",
				darkConfig: "no scale: dark mode's settings, at their defaults (below)",
				preflight: "no scale: the preflight's categories, at their defaults (below)",
				corner: "no scale: no corner shape until @rounded names one",
				layer: "no scale: no @cascade layer until one is declared",
			},
		);
	});

	it("ships the colour palette and the spacing base", () => {
		expect(start.spacing.base).toBe("0.25rem");
		expect(Object.keys(start.colors).length).toBeGreaterThan(0);
	});

	it("copies the shipped palette, which is frozen — shared defaults must not be mutable", () => {
		expect(Object.isFrozen(DEFAULT_COLORS)).toBe(true);
		expect(start.colors).not.toBe(DEFAULT_COLORS);
		expect(start.colors).toEqual(DEFAULT_COLORS);
	});
});

describe("defaultTheme()", () => {
	it("is what a stylesheet with no directives resolves to, every field of it", () => {
		expect(defaultTheme()).toEqual(resolveDirectives([]));
	});

	it("starts from the scales, dark mode and the preflight as they ship", () => {
		expect(defaultTheme()).toMatchObject({
			darkConfig: DEFAULT_DARK_CONFIG,
			preflight: DEFAULT_PREFLIGHT,
		});
	});

	it("is a fresh copy every call, which nothing two themes share can change", () => {
		const a = defaultTheme();
		const b = defaultTheme();
		expect(a).not.toBe(b);
		expect(a.darkConfig).not.toBe(DEFAULT_DARK_CONFIG);
		expect(a.preflight).not.toBe(DEFAULT_PREFLIGHT);
		expect(a.customUtilities).not.toBe(b.customUtilities);
	});
});
