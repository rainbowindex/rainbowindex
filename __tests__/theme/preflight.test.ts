import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";
import { callAt } from "../../src/css/calls.js";
import {
	DEFAULT_PREFLIGHT,
	perPreflightCategory,
	type PreflightCategory,
	type PreflightConfig,
	preflightModules,
	printPreflight,
} from "../../src/theme/preflight.js";
import { splitSelectorList } from "../../src/vocabulary/selector-text.js";
import { rows } from "../helpers/rows.js";
import { compileAfterTheme } from "../helpers/theme-sheet.js";
import { THEME } from "../helpers/workspace.js";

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
const printed = (layered?: boolean): string => printPreflight(preflightModules(), layered);

/**
 * The specificity of a selector made of attributes and pseudo-classes, which
 * is what the fallback and a skin's reset are made of, as the count of them
 * that weighs: `:where()` adds nothing, and `:is()`, `:not()` and `:has()` add
 * their heaviest branch. With no id and no type to count, of two such rules in
 * one layer the higher count wins, and an equal count leaves it to the order
 * the sheets load in. Anything else throws, rather than be counted wrong.
 */
function specificity(selector: string): number {
	let weight = 0;
	let at = 0;
	while (at < selector.length) {
		if (selector[at] === "[") {
			weight++;
			at = selector.indexOf("]", at) + 1;
		} else if (selector[at] === ":" && selector[at + 1] !== ":") {
			const call = callAt(selector, at + 1);
			if (call && ["is", "not", "has", "where"].includes(call.name)) {
				const branches = splitSelectorList(selector.slice(call.argStart, call.close)).map(
					specificity,
				);
				if (call.name !== "where") weight += Math.max(...branches);
				at = call.end;
			} else {
				weight++;
				at = call?.end ?? at + 1 + (/^[\w-]*/.exec(selector.slice(at + 1))?.[0].length ?? 0);
			}
		} else {
			throw new Error(`Not an attribute or a pseudo-class at ${at}: ${selector}`);
		}
	}
	return weight;
}

/** The rules of a sheet that stand in a `@layer`, with the layer each is in. */
function layered(css: string): { layer: string; rule: Rule }[] {
	const rules: { layer: string; rule: Rule }[] = [];
	postcss.parse(css).walkAtRules("layer", (layer) => {
		layer.each((node) => {
			if (node.type === "rule") rules.push({ layer: layer.params, rule: node });
		});
	});
	return rules;
}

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

	it("stands in the base layer, so a skin in a later layer outranks every reset", () => {
		const css = printed();
		expect(css.startsWith("@layer base {\n")).toBe(true);
		expect(css.endsWith("\n}")).toBe(true);
		expect(postcss.parse(css).nodes).toHaveLength(1);
	});

	it("leaves the layer to `@cascade` when it names one for the base", () => {
		const css = printPreflight(preflightModules(DEFAULT_PREFLIGHT), false);
		expect(css).not.toContain("@layer");
		expect(css).toContain("/* preflight: focus-visible */");
	});

	it("resets a button's padding, written with the space every declaration has", () => {
		expect(moduleText("button-reset")).toContain(
			'button, [role="button"] {\n  cursor: pointer;\n  padding: 0;\n}',
		);
		expect(everyModule()).not.toContain("padding:0");
	});
});

/** A toggle's skin, compiled after the theme as an app's entry compiles it. */
const TOGGLE_COMPILED = (
	await compileAfterTheme(
		THEME,
		'@layer base {\n\t[data-ui="toggle"] {\n\t\t@a native-reset;\n\t}\n}\n',
	)
).toString();

describe("a skin's reset", () => {
	// A skin resets the browser's paint of its parts in the layer this fallback
	// is in. While the fallback weighed as much as one attribute, a reset tied
	// it and the sheet that loaded last won, so every reset listed each part
	// twice, once more with `:focus-visible`, to win in either order.
	const fallback = layered(printed()).find(({ rule }) => rule.selector.includes(":focus-visible"));
	// The skin as an app compiles it, after the theme: it applies the theme's
	// `native-reset` in its base layer, which writes the reset there.
	const reset = layered(TOGGLE_COMPILED).find(({ rule }) =>
		rule.some((node) => node.type === "decl" && node.prop === "all"),
	);

	it("outranks the focus fallback in their one layer, with no `:focus-visible` twin", () => {
		expect(fallback?.layer).toBe("base");
		expect(reset?.layer).toBe(fallback?.layer);
		const parts = splitSelectorList(reset?.rule.selector ?? "").filter(
			(part) => !part.endsWith(":focus-visible"),
		);
		expect(parts).toEqual(['[data-ui="toggle"]']);
		for (const part of parts) {
			expect(specificity(part)).toBeGreaterThan(specificity(fallback?.rule.selector ?? ""));
		}
		// The bare pseudo-class it was written as tied with the same reset.
		expect(specificity(":focus-visible")).toBe(specificity(parts[0] ?? ""));
	});

	it("takes back every declaration the fallback writes", () => {
		// `all: unset` resets every property but `direction` and `unicode-bidi`,
		// and the fallback writes the outline alone.
		expect(
			(fallback?.rule.nodes ?? []).flatMap((node) => (node.type === "decl" ? [node.prop] : [])),
		).toEqual(["outline-width", "outline-style", "outline-offset", "outline-color"]);
		expect(
			reset?.rule.nodes.find((node) => node.type === "decl" && node.prop === "all"),
		).toMatchObject({ value: "unset" });
	});
});
