/**
 * What the `@apply` suites share, built on the test kit (helpers/engine/apply.ts,
 * helpers/engine/postcss.ts, helpers/fs/test-project.ts): the one project the plugin runs
 * in, the entry an `@apply` case compiles on both paths, the fixture theme, the
 * reader of one utility's rule, what markup compiles a class to, the surfaces a
 * class is written on, each read as its placed declarations, the `@utility`
 * graphs that cut, and the `@apply` diagnostics' sentences.
 *
 * Each sentence is pinned once, where the wording is the point; every suite
 * builds it here, so a change to the wording is one edit.
 */

import type { Container, Declaration } from "postcss";
import { declarationText } from "../../src/css/print.js";
import { escapeSelector } from "../../src/css/escape.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { applyTo } from "../helpers/engine/apply.js";
import {
	collapse,
	type PlacedDeclaration,
	placedDeclarations,
	readCSS,
} from "../helpers/engine/compiled-css.js";
import { type PostcssOutput, runPostcss } from "../helpers/engine/postcss.js";
import { compileClasses, compiledRuleText } from "../helpers/engine/rules.js";
import { type CompiledStylesheet, compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry, quietProject } from "../helpers/fs/test-project.js";
import { themeOf, withFixtures } from "../helpers/engine/theme.js";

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

/**
 * `css` compiled as the same entry ({@link APPLY_ENTRY}) on the engine's text
 * path — `compileProject`, which the CLI and an editor render take, with no
 * PostCSS in sight — with `classNames` as the markup's.
 */
export function applyEntryText(
	css: string,
	classNames: Iterable<string> = [],
): Promise<CompiledStylesheet> {
	return compileStylesheet(`${APPLY_ENTRY}${css}`, classNames);
}

/** `css` compiled as the same entry on both paths: the PostCSS plugin's, and the engine's text path. */
export async function bothPaths(
	css: string,
): Promise<{ readonly plugin: PostcssOutput; readonly text: CompiledStylesheet }> {
	return { plugin: await applyEntry(css), text: await applyEntryText(css) };
}

/** The theme `css` resolves to over the former default scales (helpers/fixtures/fixture-layers.ts). */
export function scalesTheme(css = ""): ResolvedTheme {
	return withFixtures(["scales"], themeOf(css));
}

/** The rule one utility compiles to under `theme`, whitespace collapsed, or "" for none. */
export function utilityRule(name: string, theme: ResolvedTheme): string {
	return collapse(compiledRuleText(name, theme) ?? "");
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

/** The theme `css` declares over the fixture scales: {@link scales} itself for none. */
const scalesWith = (css: string): ResolvedTheme => (css === "" ? scales() : scalesTheme(css));

/**
 * The declarations markup compiles `cls` to under `theme`, in order. They have
 * to stand in one block: a class whose declarations sit in two (a custom
 * utility with a nested block) has no one body, and a test that applies it
 * spells its blocks out. A class that warns or compiles to more than one rule
 * throws, as `compiledRuleText` does.
 */
function markupBlock(cls: string, theme: ResolvedTheme): Declaration[] {
	const blocks = new Map<Container | undefined, Declaration[]>();
	readCSS(compiledRuleText(cls, theme) ?? "").walkDecls((decl) => {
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

/** {@link markupBody} as `ruleBody` (helpers/engine/compiled-css.ts) reads a rule: every declaration closed by its `;`. */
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

// ---------------------------------------------------------------------------
// One class, every surface
// ---------------------------------------------------------------------------

/** What one surface wrote: its CSS, the codes it reported, and its declarations placed with its subject written `&`. */
export interface Written {
	readonly css: string;
	readonly codes: readonly string[];
	readonly placed: readonly PlacedDeclaration[];
}

/** The subject the body surfaces write on: the rule `.card`, and `@utility card`. */
const SUBJECT = "card";

/** `cls` in a class list, compiled under the theme `theme` declares over the fixture scales. */
export function inMarkup(cls: string, theme = ""): Written {
	const { css, codes } = compileClasses([cls], scalesWith(theme));
	return { css, codes, placed: placedDeclarations(css, `.${escapeSelector(cls)}`) };
}

/** `body` as a stylesheet rule's, on `.card`, expanded by the PostCSS `@apply` pass. */
export function inStylesheet(body: string, theme = ""): Written {
	const { css, codes } = applyTo(`.${SUBJECT} { ${body} }`, scalesWith(theme));
	return { css, codes, placed: placedDeclarations(css, `.${SUBJECT}`) };
}

/** `body` as a custom utility's, `@utility card`, compiled as the class `card`. */
export function inUtility(body: string, theme = ""): Written {
	const { css, codes } = compileClasses(
		[SUBJECT],
		scalesTheme(`${theme}\n@utility ${SUBJECT} { ${body} }`),
	);
	return { css, codes, placed: placedDeclarations(css, `.${SUBJECT}`) };
}

/**
 * The two surfaces an `@apply` body is written on besides markup, each under
 * the theme a test declares: a stylesheet rule, whose rules stand beside it,
 * and a `@utility` body, whose blocks nest in it. What they print differs by
 * design; what they place, once nesting is resolved, is markup's.
 */
export const BODY_SURFACES = [
	["a stylesheet @apply", inStylesheet],
	["a custom @utility's @apply", inUtility],
] as const;

// ---------------------------------------------------------------------------
// @utility graphs the expansion cuts
// ---------------------------------------------------------------------------

/** Two utilities that apply each other, each with a declaration of its own. */
export const CYCLE = `@utility one { color: red; @apply two; }
@utility two { color: blue; @apply one; }`;

/** Two utilities that apply each other and declare nothing else: a graph that is all cycle. */
export const HOLLOW_CYCLE = "@utility a { @apply b; }\n@utility b { @apply a; }";

/**
 * A chain of `length` utilities, `<prefix>0` to `<prefix><length - 1>`, each
 * holding `body` and applying the next. The last applies `<prefix><length>`,
 * which the chain declares with `body` alone. Past the depth limit the chain
 * is cut, and {@link applyDepthLimit} names where.
 */
export function applyChain(
	length: number,
	{ prefix = "u", body = "color: red;" }: { readonly prefix?: string; readonly body?: string } = {},
): string {
	return [
		...Array.from(
			{ length },
			(_, i) => `@utility ${prefix}${i} { ${body} @apply ${prefix}${i + 1}; }`,
		),
		`@utility ${prefix}${length} { ${body} }`,
	].join("\n");
}

// ---------------------------------------------------------------------------
// The @apply diagnostics' sentences
// ---------------------------------------------------------------------------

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
