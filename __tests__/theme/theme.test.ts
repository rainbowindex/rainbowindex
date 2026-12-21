/**
 * What a theme is before any directive runs (theme/defaults.ts): the colour
 * palette, the spacing base and the elevation shadows, and no other named
 * scale; dark mode and the preflight at their defaults, and nothing else
 * settled.
 */

import { describe, expect, it } from "vitest";
import { resolveDirectives } from "../../src/directives/resolver.js";
import { defaultTheme } from "../../src/theme/defaults.js";
import { DEFAULT_COLORS } from "../../src/theme/color/colors.js";
import { DEFAULT_SHADOWS } from "../../src/theme/elevation.js";
import { VALUE_TEXT } from "../../src/css/lexer.js";
import { splitTopLevel } from "../../src/css/top-level.js";
import { DEFAULT_DARK_CONFIG } from "../../src/theme/dark-mode.js";
import { DEFAULT_PREFLIGHT } from "../../src/theme/preflight.js";
import { rows } from "../helpers/kit/rows.js";
import { NEUTRAL } from "../helpers/fixtures/fixture-colors.js";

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
	// but the shipped defaults, so a field a theme gains is held to it on the day
	// it lands. That no class answers a token a bare theme lacks is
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
				shadows: "the elevation shadows ship (below)",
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

describe("the elevation shadows", () => {
	const layersOf = (name: string): string[] =>
		splitTopLevel(DEFAULT_SHADOWS[name] ?? "", ",", VALUE_TEXT).map((layer) => layer.trim());
	/** The layers that lift the box: every layer but the inset ones and the 1px edges. */
	const dropsOf = (name: string): string[] =>
		layersOf(name).filter(
			(layer) => !layer.startsWith("inset ") && !layer.startsWith("0 0 0 1px "),
		);
	const STEPS = ["1", "2", "3", "4", "5", "6", "7"];

	it("are px, the steps 1 to 7 and the inset steps 1 and 2", () => {
		expect(new Set(Object.keys(DEFAULT_SHADOWS))).toEqual(
			new Set(["px", ...STEPS, "1-inset", "2-inset"]),
		);
	});

	it("stack one drop a step, so a step's number is how many drops it holds", () => {
		expect(dropsOf("px")).toEqual([]);
		for (const step of STEPS) expect(dropsOf(step), step).toHaveLength(Number(step));
		for (const step of STEPS.slice(1)) {
			expect(dropsOf(step).slice(0, -1), step).toEqual(dropsOf(String(Number(step) - 1)));
		}
		expect(dropsOf("1-inset")).toEqual(dropsOf("1"));
		expect(dropsOf("2-inset")).toEqual(dropsOf("2"));
	});

	it("give every layer a light and a dark colour, so a step follows color-scheme on its own", () => {
		for (const [name, value] of Object.entries(DEFAULT_SHADOWS)) {
			for (const layer of layersOf(name))
				expect(layer, `${name}: ${value}`).toMatch(/ light-dark\(.+\)$/);
		}
	});

	it("draw the light mode's hairline outside the box, and inside it on an inset step", () => {
		const outside = "0 0 0 1px light-dark(oklch(0 0 0 / 0.06), oklch(0 0 0 / 0))";
		const inside = "inset 0 0 0 1px light-dark(oklch(0 0 0 / 0.06), oklch(1 0 0 / 0.06))";
		for (const step of ["px", ...STEPS]) {
			expect(layersOf(step), step).toContain(outside);
			expect(layersOf(step), step).not.toContain(inside);
		}
		for (const step of ["1-inset", "2-inset"]) {
			expect(layersOf(step), step).toContain(inside);
			expect(layersOf(step), step).not.toContain(outside);
		}
	});

	it("are copied into each theme from a frozen scale", () => {
		expect(Object.isFrozen(DEFAULT_SHADOWS)).toBe(true);
		const start = defaultTheme();
		expect(start.shadows).not.toBe(DEFAULT_SHADOWS);
		expect(start.shadows).toEqual(DEFAULT_SHADOWS);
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
		const a: Record<string, unknown> = defaultTheme();
		const b: Record<string, unknown> = defaultTheme();
		expect(a).not.toBe(b);
		expect(a.darkConfig).not.toBe(DEFAULT_DARK_CONFIG);
		expect(a.preflight).not.toBe(DEFAULT_PREFLIGHT);
		// Every field that holds an object — a scale, a list, a config — is each
		// theme's own.
		const objects = Object.keys(a).filter(
			(field) => typeof a[field] === "object" && a[field] !== null,
		);
		expect(objects).toEqual(
			expect.arrayContaining([
				"colors",
				"spacing",
				"shadows",
				"fonts",
				"darkConfig",
				"customUtilities",
			]),
		);
		expect(objects.filter((field) => a[field] === b[field])).toEqual([]);
	});
});
