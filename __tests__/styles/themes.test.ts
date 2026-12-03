/**
 * `rainbowindex/themes/*.css` — the semantic theme presets.
 *
 * A theme here is not a scale of values, it is a set of **roles**: a component
 * styled with `bg-surface-2` and `text-on-primary` must be styled correctly by
 * every theme in this directory, or the promise that themes are swappable is
 * only true of the one that happened to be developed against.
 *
 * So the contract below is the test. It is deliberately the full list of
 * roles, tokens, utilities and states alike, rather than a spot check: the
 * failure mode this guards is a *second* theme arriving with most of the
 * names and not all, which no rendering test would catch — the missing
 * classes compile to nothing and the components that used them go unstyled in
 * silence. Every group is read from what it is written in, so a name added
 * there joins the contract by being added: the colour roles from the role
 * table, the type, weights, tracking, radii, shadows, motion and breakpoints
 * from the reference theme's own scales, and the utilities and the states
 * from the `@utility` and `@custom` blocks of the controls every theme
 * imports.
 *
 * Each theme is read as a build reads it, its import of the controls inlined
 * (`themeText`, helpers/theme-sheet.ts). Read from `src/styles/`, not `dist/`, so this runs under
 * `pnpm test` with no build.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { BARE_SCALE_KEY } from "../../src/theme/scales.js";
import { hasRIActivation } from "../../src/directives/activation.js";
import { createClassInspector } from "../../src/engine/inspector.js";
import { messagesOf, withCode } from "../helpers/diagnostics.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { defaultTheme } from "../helpers/theme.js";
import { ALL_COLOR_ROLES, COLOR_ROLES, contractClass } from "../helpers/theme-roles.js";
import { declarationsOf, rootVariables, underReducedMotion } from "../helpers/compiled-css.js";
import {
	compileAfterTheme,
	controlsTheme,
	readShippedTheme,
	themeText,
} from "../helpers/theme-sheet.js";
import { shippedThemes, THEME, THEMES } from "../helpers/workspace.js";

const themeFiles = shippedThemes();

/** The theme the skins are drawn against, whose roles every theme fills. */
const REFERENCE = readShippedTheme(THEME).theme;

/** The controls every theme imports, whose utilities and states every theme defines. */
const SHARED = controlsTheme();

/** The classes a scale's names make: `<prefix>-<name>`, and the bare key as the bare class. */
const classesOf = (prefix: string, scale: Readonly<Record<string, unknown>>): string[] =>
	Object.keys(scale).map((name) => (name === BARE_SCALE_KEY ? prefix : `${prefix}-${name}`));

/**
 * Every semantic role a theme must fill, as the class that reads it.
 *
 * Grouped the way a component author reaches for them. A name added here has
 * to be added to every theme; that is the point of the list existing. The
 * colour roles come from the role table, which also says how each one is
 * measured for contrast, and the controls and their states from the reference
 * theme.
 */
const CONTRACT = {
	...Object.fromEntries(
		Object.entries(COLOR_ROLES).map(([group, roles]) => [group, roles.map(contractClass)]),
	),
	type: classesOf("text", REFERENCE.text),
	weight: classesOf("font", REFERENCE.weights),
	tracking: classesOf("tracking", REFERENCE.tracking),
	// The radii the theme names, and the pill every theme keeps.
	radii: [...classesOf("rounded", REFERENCE.radii), "rounded-full"],
	shadow: classesOf("shadow", REFERENCE.shadows),
	motion: classesOf("animate", REFERENCE.animations),
	// A functional `name-*` utility is named by one of its classes.
	controls: SHARED.customUtilities.map(({ name, functional }) => (functional ? `${name}-1` : name)),
	// A state is named by a class under it, and so is a breakpoint.
	states: SHARED.customVariants.map(({ name }) => `${name}:block`),
	breakpoints: Object.keys(REFERENCE.breakpoints).map((name) => `${name}:block`),
};

/**
 * The roles a skin or a theme utility reads as variables. The durations and
 * curves not as classes: `duration-<name>` times animations as well as
 * transitions, and a part that travels on one timing and fades on another needs
 * two of each, so a skin writes a `transition` of its own over these. The
 * weights and trackings because a utility that applied their class would add
 * that class's rule to every app. A theme that wrote any of them as utility
 * blocks would still resolve the classes, and give every reader a variable that
 * is not there.
 */
const ROLE_VARIABLES = (
	[
		["duration", REFERENCE.duration],
		["ease", REFERENCE.easing],
		["weight", REFERENCE.weights],
		["tracking", REFERENCE.tracking],
	] as const
).flatMap(([prefix, scale]) => Object.keys(scale).map((name) => `--${prefix}-${name}`));

/** A theme's text as a build reads it, its controls in place. */
const source = (theme: string) => themeText(join(THEMES, theme));

/** Compile `css` after the theme, as an app's entry stylesheet does. */
const compileAfter = (theme: string, css = "") => compileAfterTheme(join(THEMES, theme), css);

/** The colours a theme's `@shadow` values compose: the layers of a lift, not roles of their own. */
function shadowLayers(theme: ReturnType<typeof analyzeProjectCSS>["theme"]): Set<string> {
	return new Set(
		Object.values(theme.shadows).flatMap((value) =>
			[...String(value).matchAll(/var\(--color-([\w-]+)/g)].map(([, name]) => name),
		),
	);
}

it("ships at least one theme", () => {
	expect(themeFiles.length).toBeGreaterThan(0);
});

describe.each(themeFiles)("%s", (theme) => {
	const analysis = analyzeProjectCSS(source(theme));

	it("compiles with no warnings", () => {
		// A preset that warns warns on every build of every project that imports
		// it, and the user cannot fix it. Nothing deprecated, nothing malformed.
		expect(messagesOf(analysis)).toEqual([]);
	});

	describe.each(Object.entries(CONTRACT))("%s", (_group, classes) => {
		it("resolves every role", () => {
			const inspect = createClassInspector(analysis.theme);
			const unresolved = classes.filter((cls) => !inspect.validate(cls).ok);
			expect(unresolved).toEqual([]);
		});
	});

	it("defines the shared controls' utilities and states, and no others", () => {
		// The contract above holds a theme to at least the shared set; this holds
		// it to exactly that set, so a utility or a state that one theme adds is
		// added to every theme, or to none.
		const names = (list: readonly { name: string }[]) => list.map(({ name }) => name).sort();
		expect(names(analysis.theme.customUtilities)).toEqual(names(SHARED.customUtilities));
		expect(names(analysis.theme.customVariants)).toEqual(names(SHARED.customVariants));
	});

	it("gives every colour it defines a row in the role table, unless a shadow composes it", () => {
		// A role with no row would be required of no theme and measured by no
		// contrast rule: the row is where it says how it is measured, or why not.
		const engine = new Set(Object.keys(defaultTheme().colors));
		const layers = shadowLayers(analysis.theme);
		const listed = new Set(ALL_COLOR_ROLES.map(({ role }) => role));
		const unlisted = Object.keys(analysis.theme.colors).filter(
			(name) => !engine.has(name) && !layers.has(name) && !listed.has(name),
		);
		expect(unlisted).toEqual([]);
		expect(layers.size).toBeGreaterThan(0);
	});

	it("raises no contrast warning for a role used the way its class names it", async () => {
		// RI-1106 is the one check a theme can fail from inside a consumer's build,
		// and a preset that warns warns on every build of every project that
		// imports it. A `-solid` is a fill: `bg-success-solid` is a badge whose
		// label carries a token of its own, and a mid-tone fill is unreadable as
		// text by design. The contract above names each role by the class it is
		// for, so compiling all of them is the whole question.
		const result = await compileStylesheet(source(theme), Object.values(CONTRACT).flat());
		expect(withCode(result, "RI-1106")).toEqual([]);
	});

	it("gives every duration, curve, weight and tracking a variable that a skin can read", async () => {
		const variables = rootVariables(
			await compileAfter(
				theme,
				`.part { --reads: ${ROLE_VARIABLES.map((name) => `var(${name})`).join(" ")}; }`,
			),
		);
		for (const name of ROLE_VARIABLES) expect(variables[name], name).toMatch(/\S/);
	});

	it("names its keyframes in every animation shorthand", () => {
		// RI-1049's failure is silent by construction: a shorthand that names
		// another animation is valid CSS, so the class applies, the keyframes are
		// emitted, and nothing moves. This checks the value itself, not the warning.
		const animations = Object.entries(analysis.theme.animations);
		expect(animations.length).toBeGreaterThan(0);
		for (const [name, definition] of animations) {
			expect(definition.shorthand.split(/\s+/), `${name} does not name itself`).toContain(name);
			expect(definition.keyframes, `${name} has no keyframes`).not.toBe("");
		}
	});
});

describe("one import is enough", () => {
	it("activates the compiler on a theme import alone", () => {
		// The whole promise of this directory: `@import "rainbowindex/themes/x.css"`
		// and nothing else. Without activation the file is left untouched, every
		// class compiles to nothing, and the failure looks like a broken theme
		// rather than a stylesheet the compiler never read.
		for (const theme of themeFiles) {
			expect(hasRIActivation(`@import "rainbowindex/themes/${theme}";`), theme).toBe(true);
		}
	});

	it("does not activate on a specifier that only looks like one", () => {
		expect(hasRIActivation('@import "rainbowindex/themes/../../evil.css";')).toBe(false);
		expect(hasRIActivation('@import "rainbowindex/themes/nested/x.css";')).toBe(false);
		expect(hasRIActivation('@import "other/themes/neutral.css";')).toBe(false);
	});
});

describe("the cost of importing one", () => {
	it("adds no rule at all", async () => {
		// Importing the theme and using none of it costs nothing but the tokens.
		// A class an `@a` inside a `@utility` names used to become a rule of its
		// own in every app that imported the theme, used or not — `.focus-ring`,
		// `.inset-ring`, `.inset-ring-critical` — because the entry's `@apply`
		// collection read the directive bodies as well as the user's own CSS.
		// The utility applies those classes; the app does not.
		const root = await compileAfter("neutral.css");
		const rules: string[] = [];
		root.walkRules(/^\./, (rule) => {
			rules.push(rule.selector);
		});
		expect(rules.sort()).toEqual([]);
		// Nor does a role reach `:root` before something reads it.
		expect(
			Object.keys(rootVariables(root)).filter((name) => ROLE_VARIABLES.includes(name)),
		).toEqual([]);
	});

	it("brings a field's weight into `:root` once a field is used", async () => {
		const root = await compileAfter("neutral.css", ".part { @a field-box; }");
		expect(rootVariables(root)["--weight-normal"]).toBe("400");
		expect(declarationsOf(root, ".part")["font-weight"]).toBe("var(--weight-normal)");
	});
});

describe("swappability", () => {
	it("lets a project redeclare any token after the import", () => {
		const withOverride = analyzeProjectCSS(
			`${source("neutral.css")}\n@color { accent-solid: oklch(0.55 0.2 280) / oklch(0.75 0.14 280); }`,
		);
		expect(messagesOf(withOverride)).toEqual([]);
		const inspect = createClassInspector(withOverride.theme);
		expect(inspect.validate("bg-accent-solid").ok).toBe(true);
		// The override reached the emitted CSS, not just the token table — a
		// theme whose values could not be overridden would still validate.
		expect(inspect.explain("bg-accent-solid")?.css).toBeDefined();
		expect(JSON.stringify(withOverride.theme.colors?.["accent-solid"] ?? "")).toContain(
			"0.55 0.2 280",
		);
	});

	it("lets a project retime a motion role, which retimes what reads its variable", async () => {
		// Redeclared the way every token is, a duration reaches whatever reads its
		// variable, such as a field's fade. Nothing reads it through
		// `duration-fast`, so no animation on a control changes speed.
		const root = await compileAfter(
			"neutral.css",
			`@duration { fast: 100ms; }\n.part { @a field-box field-focus field-invalid control-disabled; }`,
		);
		expect(rootVariables(root)["--duration-fast"]).toBe("100ms");
		const transitions = Object.entries(declarationsOf(root, ".part"))
			.filter(([prop]) => prop.startsWith("transition") || prop === "--paint-transition")
			.map(([, value]) => value);
		expect(transitions.join(" ")).toContain("var(--duration-fast)");
		const animations: string[] = [];
		root.walkRules((rule) => {
			if (underReducedMotion(rule)) return;
			rule.each((node) => {
				if (node.type === "decl" && node.prop.startsWith("animation"))
					animations.push(`${rule.selector}: ${node.prop}`);
			});
		});
		expect(animations).toEqual([]);
	});

	it("times the entrances by the motion roles, so retiming one retimes them", async () => {
		const root = await compileAfter(
			"neutral.css",
			"@duration { normal: 120ms; }\n.popup { @a animate-popup-in; }\n.veil { @a animate-overlay-in; }",
		);
		const variables = rootVariables(root);
		expect(variables["--duration-normal"]).toBe("120ms");
		for (const name of ["popup-in", "overlay-in"]) {
			expect(variables[`--animate-${name}`], name).toBe(
				`${name} var(--duration-normal) var(--ease-standard)`,
			);
		}
	});
});

describe("shared control geometry", () => {
	it("lifts a resting field and gives an invalid field one inset critical contour", async () => {
		const root = await compileAfter(
			"neutral.css",
			".rest { @a field-box; }\n.invalid { @a field-box field-invalid; }",
		);
		const declarations = (selector: string) => declarationsOf(root, selector);
		expect(declarations(".rest")["--ri-shadow"]).toContain("var(--color-shadow-drop-1)");
		expect(declarations(".rest")["--ri-inset-ring-shadow"]).toContain("0.5px");
		expect(declarations(".invalid")["--ri-inset-ring-color"]).toBe(
			"var(--color-critical-border-subtle)",
		);
		expect(declarations(".invalid")["background-color"]).toBe("var(--color-critical-subtle)");
	});

	it("draws keyboard focus as an outline that leaves the box and its elevation alone", async () => {
		const root = await compileAfter(
			"neutral.css",
			".part { @a control-base shadow-default focus-ring; }",
		);
		const declarations = declarationsOf(root, ".part");
		expect(declarations.outline).toBe("2px solid var(--color-accent-border-focus)");
		expect(declarations["box-shadow"]).toContain("--ri-shadow");
		expect(Object.keys(declarations).filter((name) => /^border(?!-radius)/.test(name))).toEqual([]);
	});

	it("supports system and application motion preferences without retiming normal controls", async () => {
		const root = await compileAfter("neutral.css");
		// What each trigger turns down: the app's attribute, or the system's query.
		const still = { attribute: {} as Record<string, string>, media: {} as Record<string, string> };
		root.walkRules((rule) => {
			const trigger = underReducedMotion(rule);
			if (trigger === null) return;
			rule.walkDecls((decl) => {
				still[trigger][decl.prop] = decl.value;
			});
		});
		expect(still.attribute).toMatchObject({
			"animation-duration": "0s",
			"transition-duration": "0s",
			"scroll-behavior": "auto",
		});
		expect(still.media).toEqual(still.attribute);
	});
});
