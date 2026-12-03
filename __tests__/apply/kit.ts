/**
 * What the `@apply` suites share, built on the test kit (helpers/apply.ts,
 * helpers/postcss.ts, helpers/test-project.ts): the one project the plugin runs
 * in, the entry an `@apply` case compiles, the fixture theme, the reader of one
 * utility's rule, what markup compiles a class to, and the `@apply`
 * diagnostics' sentences.
 *
 * Each sentence is pinned once, in `surfaces.test.ts`, where the wording is the
 * point (both paths say it "in the same words"); every other suite builds it
 * here, so a change to the wording is one edit.
 */

import type { Container, Declaration } from "postcss";
import { declarationText } from "../../src/css/print.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { collapse, readCSS } from "../helpers/compiled-css.js";
import { type PostcssOutput, runPostcss } from "../helpers/postcss.js";
import { ruleText } from "../helpers/rules.js";
import { entry, quietProject } from "../helpers/test-project.js";
import { themeOf, withFixtures } from "../helpers/theme.js";

/** The one quiet project the plugin runs in: a page that holds no class. */
export const APPLY_PROJECT = quietProject();

/**
 * The entry an `@apply` case compiles in front of its own CSS. No breakpoint
 * ships, so the responsive-variant cases get the one they use.
 */
export const APPLY_ENTRY = entry("@breakpoint { md: 48rem; }\n");

/** `css` compiled by the PostCSS plugin as an entry ({@link APPLY_ENTRY}), in {@link APPLY_PROJECT}. */
export function applyEntry(css: string): Promise<PostcssOutput> {
	return runPostcss(`${APPLY_ENTRY}${css}`, { cwd: APPLY_PROJECT });
}

/** `css` compiled by the PostCSS plugin as written, in {@link APPLY_PROJECT}. */
export function applyRun(css: string): Promise<PostcssOutput> {
	return runPostcss(css, { cwd: APPLY_PROJECT });
}

/** The theme `css` resolves to over the former default scales (helpers/fixture-layers.ts). */
export function scalesTheme(css = ""): ResolvedTheme {
	return withFixtures(["scales"], themeOf(css));
}

/** The rule one utility compiles to under `theme`, whitespace collapsed, or "" for none. */
export function utilityRule(name: string, theme: ResolvedTheme): string {
	return collapse(ruleText(name, theme) ?? "");
}

// ---------------------------------------------------------------------------
// What a class declares, read off markup
//
// Markup is the oracle for what a class declares. An `@apply` test states
// where the declarations land: which rule or block, under which selector and
// at-rules, in what order. What the declarations are, it reads here, so a
// change to a generator or to the printer moves markup and `@apply` together
// and fails only the suites about that generator. A literal stays where the
// test's own CSS wrote it: a declaration in the stylesheet or the `@utility`
// body under test.
// ---------------------------------------------------------------------------

let plainScales: ResolvedTheme | undefined;

/**
 * The fixture scales with nothing declared over them. One object, so the
 * caches the compiler keys by theme hold one entry for it.
 */
function scales(): ResolvedTheme {
	plainScales ??= scalesTheme();
	return plainScales;
}

/**
 * The declarations markup compiles `cls` to under `theme`, in order. They have
 * to stand in one block: a class whose declarations sit in two (a custom
 * utility with a nested block) has no one body, and a test that applies it
 * spells its blocks out. A class that warns or compiles to more than one rule
 * throws, as `ruleText` does.
 */
function markupBlock(cls: string, theme: ResolvedTheme): Declaration[] {
	const blocks = new Map<Container | undefined, Declaration[]>();
	readCSS(ruleText(cls, theme) ?? "").walkDecls((decl) => {
		blocks.set(decl.parent, [...(blocks.get(decl.parent) ?? []), decl]);
	});
	const [only, ...more] = blocks.values();
	if (only === undefined || more.length > 0) {
		throw new Error(
			`markup declares "${cls}" in ${blocks.size} blocks; a test reads one block's body here.`,
		);
	}
	return only;
}

/**
 * What markup compiles each of `classes` to under `theme` (the fixture scales
 * by default), in the order they are given, as `collapse` reads a block's
 * inside: `property: value` joined by "; ", the last with no `;`. The order
 * is the test's to state: a test of the order the classes land in lists them
 * in that order.
 *
 *     expect(utilityRule("card", theme)).toBe(`.card { &:hover { ${markupBody(["p-8", "underline"])} } }`);
 */
export function markupBody(
	classes: string | readonly string[],
	theme: ResolvedTheme = scales(),
): string {
	return [classes]
		.flat()
		.flatMap((cls) => markupBlock(cls, theme))
		.map((decl) => declarationText(decl.prop, decl.value, decl.important))
		.join("; ");
}

/** {@link markupBody} as `ruleBody` (helpers/compiled-css.ts) reads a rule: every declaration closed by its `;`. */
export function markupRuleBody(
	classes: string | readonly string[],
	theme: ResolvedTheme = scales(),
): string {
	return `${markupBody(classes, theme)};`;
}

/** The value of the one declaration markup compiles `cls` to under `theme`; any other count throws. */
export function markupValue(cls: string, theme: ResolvedTheme = scales()): string {
	const [only, ...more] = markupBlock(cls, theme);
	if (more.length > 0) {
		throw new Error(`markup compiles "${cls}" to ${more.length + 1} declarations, not one.`);
	}
	return only.value;
}

/** Two utilities that apply each other. */
export const CYCLE = `@utility one { color: red; @apply two; }
@utility two { color: blue; @apply one; }`;

/** RI-1005 for a class no utility resolves, in a stylesheet's `@apply` or in `@utility`'s. */
export function unknownInApply(cls: string, utility?: string): string {
	const where = utility === undefined ? "@apply" : `@apply in @utility "${utility}"`;
	return `[RI-1005] Unknown utility "${cls}" in ${where}. Correct the class name. The class was skipped.`;
}

/** RI-1005 for an `@apply` that comes back to the utility `name`. */
export function circularApply(name: string): string {
	return `[RI-1005] Circular @apply in @utility "${name}". Break the cycle. The inner @apply was skipped.`;
}

/** RI-1005 for the utility `name`, one `@apply` past the depth limit. */
export function applyDepthLimit(name: string): string {
	return `[RI-1005] @apply recursion depth limit reached in @utility "${name}". Shorten the chain. The inner @apply was skipped.`;
}
