/**
 * The stylesheet assembly writes (compile/assembly.ts, compile/layers.ts): one
 * `@property` per name, each generated section its own unless `@cascade`
 * wraps it, the corner-shape section `@rounded` asks for, each font slot's
 * output once, the project's own CSS apart from the sections, and the whole
 * stylesheet a plain value on the result.
 */

import { describe, expect, it } from "vitest";
import { assembleStylesheet } from "../../src/compile/assembly.js";
import type { FontSlot } from "../../src/fonts/model.js";
import { DISCARD } from "../../src/report.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { googleFace, googleSlot } from "../helpers/fonts.js";
import { compileClasses } from "../helpers/rules.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { defaultTheme } from "../helpers/theme.js";

describe("@property blocks", () => {
	it("keeps every `@register` name, in the one set of name characters", async () => {
		// Read with an ASCII class, both names were `--caf`, and the second rule
		// was dropped as a duplicate of the first.
		const { css, codes } = await compileStylesheet('@register --café, --cafë { syntax: "*"; }');
		expect(codes).toEqual([]);
		expect(css).toContain("@property --café {");
		expect(css).toContain("@property --cafë {");
	});

	it("lets a `@register` of an engine slot replace the engine's own rule", async () => {
		const { css } = await compileStylesheet(
			'@shadow { md: 0 1px 2px var(--ri-shadow-color, #0003); }\n@register --ri-shadow-alpha { syntax: "*"; }',
			["shadow-md"],
		);
		expect(css.match(/@property --ri-shadow-alpha \{/g)).toHaveLength(1);
		expect(css).toContain('@property --ri-shadow-alpha {\n  syntax: "*";');
	});
});

describe("sections", () => {
	it("keeps each base section its own where no layer wraps the base", async () => {
		for (const cascade of ["", "@cascade { utilities: utilities; }\n"]) {
			const { sections, css, userCSS } = await compileStylesheet(`${cascade}${BRAND_COLOR}`, [
				"text-brand-500",
				"p-4",
			]);
			expect(
				sections.some((section) => section.startsWith(":root {")),
				cascade,
			).toBe(true);
			expect(css).toBe([...sections, ...(userCSS ? [userCSS] : [])].join("\n\n"));
		}
	});

	it("carries the project's own CSS apart from the generated sections, after them", async () => {
		const result = await compileStylesheet(`${BRAND_COLOR}.custom { color: red; }`, ["p-4"]);
		expect(result.userCSS).toContain(".custom");
		expect(result.sections.join("\n\n")).not.toContain(".custom");
		expect(result.css).toBe([...result.sections, result.userCSS].join("\n\n"));
	});

	it("has no user CSS, and is the sections alone, for a stylesheet of directives only", async () => {
		const result = await compileStylesheet(BRAND_COLOR, ["p-4"]);
		expect(result.userCSS).toBe("");
		expect(result.css).toBe(result.sections.join("\n\n"));
	});

	it("writes the whole stylesheet as a value the result holds", async () => {
		const result = await compileStylesheet(`${BRAND_COLOR}.own { color: red; }`, ["p-4"]);
		expect(Object.getOwnPropertyDescriptor(result, "css")?.get).toBeUndefined();
		expect({ ...result }.css).toBe(result.css);
	});
});

describe("@cascade wrapping", () => {
	const LAYERED = "@cascade {\n  base: base;\n  utilities: utilities;\n}";
	const utilitiesBlock = (css: string) => css.match(/@layer utilities \{[\s\S]*?\n\}/)?.[0] ?? "";

	it("wraps the utility rules in the utilities layer", async () => {
		const { css } = await compileStylesheet(LAYERED, ["p-4"]);
		expect(utilitiesBlock(css)).toContain(".p-4");
	});

	it("leaves preflight in the base layer when no utility rule compiles", async () => {
		// Preflight and the tokens belong to the base layer; a positional pop()
		// wrapped whichever section happened to be last.
		const { css } = await compileStylesheet(LAYERED);
		expect(utilitiesBlock(css)).not.toContain("box-sizing");
		expect(css).toContain("@layer base {");
	});
});

describe("the corner-shape section", () => {
	/** The section the assembly writes for `css` compiled for `classes`, or null when it writes none. */
	const cornerShape = async (css: string, classes: string[] = []): Promise<string | null> =>
		(await compileStylesheet(css, classes)).sections.find((section) =>
			section.includes("corner-shape"),
		) ?? null;

	// The section follows the directive alone. A radius reaches the output
	// through several paths — compiled classes, @apply-inlined declarations,
	// hand-authored CSS — so any usage-based gate would silently drop the shape
	// for the paths it cannot see.
	it.each([
		["no class at all", []],
		["a numeric radius", ["rounded-4"]],
		["an arbitrary radius", ["rounded-[2rem]"]],
		["no radius", ["p-4"]],
	])(
		"carries the shape and an @supports block that scales the radii to match, with %s",
		async (_classes, classes) => {
			const css = await cornerShape("@rounded squircle;", classes);
			expect(css).toContain("corner-shape: squircle");
			expect(css).toContain("@supports (corner-shape: squircle)");
			expect(css).not.toContain("@supports not");
			expect(css).toContain("--ri-rounded-scale: 1.6");
		},
	);

	it("writes a superellipse() as the shape and the @supports condition", async () => {
		const css = await cornerShape("@rounded superellipse(2.5);");
		expect(css).toContain("corner-shape: superellipse(2.5)");
		expect(css).toContain("@supports (corner-shape: superellipse(2.5))");
	});

	it("has no @supports block for a shape whose scale is 1", async () => {
		// `round` needs no compensation: its own default scale is 1.
		const css = await cornerShape("@rounded round;");
		expect(css).toContain("corner-shape: round");
		expect(css).not.toContain("@supports");
	});

	it.each([
		["no class at all", []],
		["a radius", ["rounded-4"]],
	])("is not written when no shape is configured, with %s", async (_classes, classes) => {
		expect(await cornerShape("", classes)).toBeNull();
	});
});

/**
 * Each demanded slot's font output is generated once per assembly and kept
 * apart from every other slot's. The assembly caches the output by the slot
 * object — the resolver builds each theme's `fonts` once, so two slots are two
 * objects however alike their fields — where a key read off the slot's
 * top-level fields once collapsed two slots that differed in a nested face —
 * its weight — into one entry, and one slot's `@import` was written for the
 * other.
 */
describe("font output per slot", () => {
	const google = (slot: string, family: string, weight: string): FontSlot =>
		googleSlot({ slot, family, face: googleFace({ weight }) });

	/** The stylesheet for a theme of the two slots, both demanded by a class. */
	const assembled = (sans: FontSlot, mono: FontSlot): string => {
		const fontTheme = { ...defaultTheme(), fonts: [sans, mono] };
		const compilation = compileClasses(["font-sans", "font-mono"], fontTheme);
		return assembleStylesheet(compilation, fontTheme, DISCARD).join("\n\n");
	};

	/** The Google `@import` rules a stylesheet carries, in order. */
	const importsOf = (css: string): string[] => css.match(/@import url\("[^"]*"\);/g) ?? [];

	const occurrences = (css: string, text: string): number => css.split(text).length - 1;

	it("writes each slot's @import once, however often the base is rendered", () => {
		const css = assembled(google("sans", "Inter", "400"), google("mono", "Roboto", "400"));
		const imports = importsOf(css);
		expect(imports).toHaveLength(2);
		for (const rule of imports) expect(occurrences(css, rule)).toBe(1);
		expect(occurrences(css, "--font-sans:")).toBe(1);
		expect(occurrences(css, "--font-mono:")).toBe(1);
	});

	it("tells two slots of one family apart by their face weight", () => {
		// The nested face is part of what a slot is: with it left out of the
		// cache key, both slots fetched the 400 weight.
		const css = assembled(google("sans", "Inter", "400"), google("mono", "Inter", "700"));
		const [sans, mono] = importsOf(css);
		expect(sans).not.toBe(mono);
		expect(sans).toContain("400");
		expect(mono).toContain("700");
	});

	it("tells two slots apart by their family", () => {
		const css = assembled(google("sans", "Inter", "400"), google("mono", "Roboto", "400"));
		const [sans, mono] = importsOf(css);
		expect(sans).toContain("Inter");
		expect(sans).not.toContain("Roboto");
		expect(mono).toContain("Roboto");
		expect(mono).not.toContain("Inter");
	});

	it("tells two slots of one configuration apart by their slot", () => {
		// The same family and faces under two slots is two outputs: each slot's
		// variable names the slot, so neither can stand in for the other.
		const css = assembled(google("sans", "Inter", "400"), google("mono", "Inter", "400"));
		expect(css).toMatch(/--font-sans: "Inter"/);
		expect(css).toMatch(/--font-mono: "Inter"/);
		expect(occurrences(css, "--font-sans:")).toBe(1);
		expect(occurrences(css, "--font-mono:")).toBe(1);
	});
});
