/**
 * The preflight (theme/preflight.ts): the modules each category writes and
 * what each is for, printed whole and bare for the compile to place in a
 * layer. Then the focus fallback against a skin's reset, the two rules that
 * meet in that layer.
 */

import { beforeAll, describe, expect, it } from "vitest";
import {
	perPreflightCategory,
	type PreflightCategory,
	type PreflightConfig,
	preflightModules,
	printPreflight,
} from "../../src/theme/preflight.js";
import { type ReadRule, readRules } from "../helpers/engine/compiled-css.js";
import { rows } from "../helpers/kit/rows.js";
import { compileAfterTheme } from "../helpers/engine/shipped-styles.js";

/** Every category off: a config to turn single ones back on in. */
const NONE: PreflightConfig = perPreflightCategory(false);

/** The modules each category writes, in the order the sheet writes them. */
const CATEGORY_MODULES: Readonly<Record<PreflightCategory, readonly string[]>> = {
	core: ["box-sizing", "margins", "borders", "root-defaults", "hidden"],
	typography: ["font-smoothing", "font-inherit", "heading-sizes", "link-reset"],
	content: ["media-block", "list-reset", "table-reset", "hr-reset"],
	forms: ["button-reset", "input-reset", "textarea-reset", "fieldset-reset"],
	interactive: ["focus-visible", "dialog-reset", "summary-reset"],
	modern: ["interpolate-size", "overflow-wrap", "color-scheme"],
};

/** The names of the modules `config` turns on, in the order the sheet writes them. */
const namesOf = (config?: PreflightConfig): string[] =>
	preflightModules(config).map(({ name }) => name);

/** The CSS of the default module `name`, which throws for a module the default does not turn on. */
function moduleText(name: string): string {
	const found = preflightModules().find((module) => module.name === name);
	if (found === undefined) throw new Error(`the default preflight writes no module ${name}`);
	return found.css;
}

/** Every default module's CSS, as one text to look through. */
const everyModule = (): string =>
	preflightModules()
		.map(({ css }) => css)
		.join("\n");

/** The default sheet as compile prints it. */
const printed = (): string => printPreflight(preflightModules());

describe("the preflight", () => {
	describe("writes each category's modules, and none of another's", () => {
		rows(CATEGORY_MODULES, (category, modules) => {
			expect(namesOf({ ...NONE, [category]: true })).toEqual(modules);
		});
	});

	it("writes every module by default, category by category", () => {
		expect(namesOf()).toEqual(Object.values(CATEGORY_MODULES).flat());
	});

	it("writes nothing with every category off", () => {
		expect(preflightModules(NONE)).toEqual([]);
		expect(printPreflight(preflightModules(NONE))).toBe("");
	});

	describe("writes what each module is for", () => {
		rows(
			{
				"box-sizing": ["box-sizing: border-box"],
				margins: ["pre, ol, ul, menu {", "margin: 0"],
				borders: ["border-width: 0", "border-color: inherit"],
				"root-defaults": [
					"line-height: 1.5",
					"font-family: var(--font-sans)",
					"font-family: var(--font-mono)",
				],
				hidden: ['[hidden]:where(:not([hidden="until-found"]))'],
				"font-smoothing": ["-webkit-font-smoothing: antialiased"],
				"font-inherit": ["font-family: inherit"],
				"media-block": ["display: block", "max-inline-size: 100%", "block-size: auto"],
				"list-reset": ["ol, ul, menu {\n  list-style: none;"],
				"button-reset": ["cursor: pointer", "background-image: none"],
				// The placeholder follows the text colour.
				"input-reset": ["color-mix(in oklab, currentColor 48%, transparent)", "appearance: button"],
				"textarea-reset": ["resize: vertical"],
				"fieldset-reset": ["legend {"],
				"focus-visible": [":focus-visible"],
				"interpolate-size": ["@supports (interpolate-size: allow-keywords)"],
				"color-scheme": [
					"color-scheme: light dark",
					'html[data-appearance="dark"]',
					'html[data-appearance="light"]',
				],
			},
			(name, fragments) => {
				const text = moduleText(name);
				for (const fragment of fragments) expect(text).toContain(fragment);
			},
		);
	});

	it("keeps the fallback stacks out of the reset", () => {
		// The stacks live in the font token emission, not in the preflight.
		const css = everyModule();
		for (const fallback of ["--sans-fallback", "--serif-fallback", "--mono-fallback"]) {
			expect(css).not.toContain(fallback);
		}
	});

	it("neutralizes native paint without designing a form control", () => {
		const css = everyModule();
		expect(css).not.toContain("background-position");
		expect(css).not.toContain("oklch(0.556 0 0)");
		expect(css).not.toContain("text-wrap: balance");
		expect(css).not.toContain("text-wrap: pretty");
		expect(css).not.toContain(":focus:not(:focus-visible)");
	});

	it("prints each module whole under its name, the focus fallback at no specificity", () => {
		expect(printed()).toContain(
			"/* preflight: focus-visible */\n:where(:focus-visible) {\n  outline-width: 2px;\n  outline-style: solid;\n  outline-offset: 2px;\n  outline-color: currentColor;\n}",
		);
	});

	it("prints the sheet bare, for the compile to place in a layer", () => {
		const css = printed();
		expect(css).not.toContain("@layer");
		expect(css.startsWith("/* preflight: box-sizing */\n")).toBe(true);
	});

	it("resets a button's padding, written with the space every declaration has", () => {
		expect(moduleText("button-reset")).toContain(
			'button, [role="button"] {\n  cursor: pointer;\n  padding: 0;\n}',
		);
		expect(everyModule()).not.toContain("padding:0");
	});
});

describe("a skin's reset", () => {
	// A skin resets the browser's paint of its parts in the layer the focus
	// fallback is in. While the fallback weighed as much as one attribute, a
	// reset tied it and the sheet that loaded last won, so every reset listed
	// each part twice, once more with `:focus-visible`, to win in either order.
	let layered: ReadRule[];
	beforeAll(async () => {
		// A toggle's skin as an app compiles it, after the theme: it applies the
		// theme's `native-reset` in its base layer, which writes the reset there.
		const toggle = await compileAfterTheme(
			'@layer base {\n\t[data-ui="toggle"] {\n\t\t@a native-reset;\n\t}\n}\n',
		);
		expect(toggle.codes, "what compiling the skin reported").toEqual(["RI-1401"]);
		layered = readRules(toggle.result.root).filter(({ wrappers }) => wrappers.length > 0);
	});
	const fallback = () => layered.find(({ selector }) => selector === ":where(:focus-visible)");
	const reset = () => layered.find(({ own }) => "all" in own);

	it("outranks the focus fallback in their one layer, with no `:focus-visible` twin", () => {
		expect(fallback()?.wrappers).toEqual(["@layer base"]);
		expect(reset()?.wrappers).toEqual(["@layer base"]);
		// `:where()` weighs nothing, so the one attribute the reset is written as
		// outranks the fallback. The bare `:focus-visible` the fallback was once
		// written as weighed as much as that attribute, and tied with it.
		expect(reset()?.selector).toBe('[data-ui="toggle"]');
	});

	it("takes back every declaration the fallback writes", () => {
		// `all: unset` resets every property but `direction` and `unicode-bidi`,
		// and the fallback writes the outline alone.
		expect(Object.keys(fallback()?.own ?? {})).toEqual([
			"outline-width",
			"outline-style",
			"outline-offset",
			"outline-color",
		]);
		expect(reset()?.own.all).toBe("unset");
	});
});
