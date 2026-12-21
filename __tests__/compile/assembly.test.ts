/**
 * The stylesheet assembly writes (compile/assembly.ts, compile/layers.ts): one
 * `@property` per name, each generated section its own unless `@cascade`
 * wraps it, the corner-shape section `@rounded` asks for, each font slot's
 * output once, the project's own CSS apart from the sections, and the whole
 * stylesheet a plain value on the result.
 */

import { describe, expect, it } from "vitest";
import { assembleStylesheet } from "../../src/compile/assembly.js";
import { sectionTexts } from "../../src/compile/layers.js";
import type { FontSlot } from "../../src/fonts/model.js";
import { DISCARD } from "../../src/report.js";
import {
	atRules,
	declared,
	ownDeclarations,
	type ReadRule,
	readRules,
	rulesFor,
	type RuleShape,
	ruleShapes,
} from "../helpers/engine/compiled-css.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { googleFace, googleSlot } from "../helpers/engine/fonts.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { shippedDefaults } from "../helpers/engine/theme.js";
import { sectionOf, tokenSection } from "./compiled.js";

describe("@property blocks", () => {
	/** The name of each `@property` block `css` holds, in order. */
	const registered = (css: string): string[] =>
		atRules(css, "property").map(({ params }) => params);

	it("keeps every `@register` name, in the one set of name characters", async () => {
		// Read with an ASCII class, both names were `--caf`, and the second rule
		// was dropped as a duplicate of the first.
		const { css, codes } = await compileStylesheet('@register --café, --cafë { syntax: "*"; }');
		expect(codes).toEqual([]);
		expect(registered(css)).toEqual(["--café", "--cafë"]);
	});

	it("lets a `@register` of an engine slot replace the engine's own rule", async () => {
		const { css } = await compileStylesheet(
			'@shadow { md: 0 1px 2px var(--ri-shadow-color, #0003); }\n@register --ri-shadow-alpha { syntax: "*"; }',
			["shadow-md"],
		);
		const alpha = atRules(css, "property").filter(({ params }) => params === "--ri-shadow-alpha");
		expect(alpha.map(ownDeclarations)).toEqual([{ syntax: '"*"', inherits: "false" }]);
	});
});

describe("sections", () => {
	it("keeps each base section its own where no layer wraps the base", async () => {
		for (const cascade of ["", "@cascade { utilities: utilities; }\n"]) {
			const { kinded, sections, css, userCSS } = await compileStylesheet(
				`${cascade}${BRAND_COLOR}`,
				["text-brand-500", "p-4"],
			);
			expect(tokenSection({ kinded }), cascade).toBeDefined();
			expect(css).toBe([...sections, ...(userCSS ? [userCSS] : [])].join("\n\n"));
		}
	});

	it("carries the project's own CSS apart from the generated sections, after them", async () => {
		const result = await compileStylesheet(`${BRAND_COLOR}.custom { color: red; }`, ["p-4"]);
		expect(rulesFor(result.userCSS, "custom")).toHaveLength(1);
		expect(rulesFor(result.sections.join("\n\n"), "custom")).toEqual([]);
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
	/** The outermost at-rule around each rule `rules` holds: its layer, or "" for none. */
	const layersOf = (rules: readonly ReadRule[]): string[] =>
		rules.map(({ wrappers }) => wrappers[0] ?? "");

	it("wraps the utility rules in the utilities layer", async () => {
		const { css } = await compileStylesheet(LAYERED, ["p-4"]);
		expect(layersOf(rulesFor(css, "p-4"))).toEqual(["@layer utilities"]);
	});

	it("leaves preflight in the base layer when no utility rule compiles", async () => {
		// Preflight and the tokens belong to the base layer; a positional pop()
		// wrapped whichever section happened to be last.
		const { css } = await compileStylesheet(LAYERED);
		const preflight = readRules(css).filter(({ own }) => "box-sizing" in own);
		expect(preflight).not.toEqual([]);
		expect(new Set(layersOf(preflight))).toEqual(new Set(["@layer base"]));
	});
});

describe("the corner-shape section", () => {
	/**
	 * The rules of the corner-shape section the assembly writes for `css`
	 * compiled for `classes`, or null when it writes none.
	 */
	const cornerShape = async (css: string, classes: string[] = []): Promise<RuleShape[] | null> => {
		const section = sectionOf(await compileStylesheet(css, classes), "corner-shape");
		return section === undefined ? null : ruleShapes(section);
	};

	/** The at-rules a section's rules sit in, each once. */
	const conditionsOf = (rules: readonly RuleShape[] | null): string[] => [
		...new Set((rules ?? []).flatMap(({ wrappers }) => wrappers)),
	];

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
			const rules = await cornerShape("@rounded squircle;", classes);
			expect(rules).toContainEqual({
				wrappers: [],
				selector: ":root",
				declarations: ["corner-shape: squircle;"],
			});
			expect(conditionsOf(rules)).toEqual(["@supports (corner-shape: squircle)"]);
			expect(rules).toContainEqual({
				wrappers: ["@supports (corner-shape: squircle)"],
				selector: ":root",
				declarations: ["--ri-rounded-scale: 1.6;"],
			});
		},
	);

	it("writes a superellipse() as the shape and the @supports condition", async () => {
		const rules = await cornerShape("@rounded superellipse(2.5);");
		expect(rules).toContainEqual({
			wrappers: [],
			selector: ":root",
			declarations: ["corner-shape: superellipse(2.5);"],
		});
		expect(conditionsOf(rules)).toEqual(["@supports (corner-shape: superellipse(2.5))"]);
	});

	it("has no @supports block for a shape whose scale is 1", async () => {
		// `round` needs no compensation: its own default scale is 1.
		const rules = await cornerShape("@rounded round;");
		expect(rules).toContainEqual({
			wrappers: [],
			selector: ":root",
			declarations: ["corner-shape: round;"],
		});
		expect(conditionsOf(rules)).toEqual([]);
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
		const fontTheme = { ...shippedDefaults(), fonts: [sans, mono] };
		const compilation = compileClasses(["font-sans", "font-mono"], fontTheme);
		return sectionTexts(assembleStylesheet(compilation, fontTheme, DISCARD)).join("\n\n");
	};

	/** What each `@import` a stylesheet carries imports, in order. */
	const importsOf = (css: string): string[] => atRules(css, "import").map(({ params }) => params);

	it("writes each slot's @import once, however often the base is rendered", () => {
		const css = assembled(google("sans", "Inter", "400"), google("mono", "Roboto", "400"));
		const imports = importsOf(css);
		expect(imports).toHaveLength(2);
		expect(new Set(imports).size).toBe(2);
		expect(declared(css, "font-sans")).toHaveLength(1);
		expect(declared(css, "font-mono")).toHaveLength(1);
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
		expect(declared(css, "font-sans")).toEqual([expect.stringMatching(/^"Inter"/)]);
		expect(declared(css, "font-mono")).toEqual([expect.stringMatching(/^"Inter"/)]);
	});
});
