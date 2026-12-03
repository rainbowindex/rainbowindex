import {
	type CompilationResult,
	type CompileOptions,
	createCompiler,
} from "../../src/engine/index.js";
import { propertyBlock } from "../../src/theme/emit.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { expect } from "vitest";
import { type RuleShape, ruleShapes } from "./compiled-css.js";
import { type Heard, heard, quiet } from "./diagnostics.js";
import { defaultTheme, themeOf } from "./theme.js";

/**
 * A compile's rules as one stylesheet text, for the assertions that read the
 * emitted CSS rather than one rule. Joined the way assembly joins the
 * utilities section (compile/assembly.ts), so a substring that holds here
 * holds in the output, and the position of one rule's text against another's
 * is its emission order.
 */
export function rulesOf(result: { readonly rules: readonly { readonly css: string }[] }): string {
	return result.rules.map((rule) => rule.css).join("\n\n");
}

/** A compile's result, with its rules as one text, its `@property` rules printed, and what it reported. */
export interface CompiledClasses extends CompilationResult, Heard {
	/** The rules' text, joined as {@link rulesOf} joins it. `keyframes` and `properties` are apart. */
	readonly css: string;
	/** Each of the result's `registrations` as the `@property` rule assembly prints. */
	readonly properties: readonly string[];
}

/**
 * Compile `classes` the way markup is compiled — variants, `!` and cascade
 * order included — against `theme`: a resolved theme, or the CSS that declares
 * one (read by `themeOf`, so a theme stylesheet that warns throws). A fresh
 * compiler per call, as an isolated build gets.
 */
export function compileClasses(
	classes: Iterable<string>,
	theme: ResolvedTheme | string = defaultTheme(),
	options?: CompileOptions,
): CompiledClasses {
	const resolved = typeof theme === "string" ? themeOf(theme) : theme;
	const result = createCompiler().compile(classes, resolved, options);
	return {
		...result,
		css: rulesOf(result),
		properties: result.registrations.map(propertyBlock),
		...heard(result),
	};
}

/**
 * The text of the one rule `cls` compiles to, or null when it compiles to none.
 * A class that warns, or compiles to more than one rule, throws: read it with
 * {@link compileClasses}, which returns both.
 */
export function ruleText(
	cls: string,
	theme: ResolvedTheme | string = defaultTheme(),
): string | null {
	const compiled = compileClasses([cls], theme);
	const { rules } = quiet(`ruleText("${cls}")`, "compileClasses()", compiled, compiled);
	if (rules.length > 1) {
		throw new Error(
			`ruleText("${cls}") compiled to ${rules.length} rules; read it with compileClasses().`,
		);
	}
	return rules[0]?.css ?? null;
}

/**
 * The one rule `cls` compiles to, as what it says ({@link RuleShape}): the
 * at-rules around it, its selector and its declarations, however the printer
 * spaced them. A class that warns, or compiles to no rule or to more than one
 * block, throws. How a rule is printed is the printer's suite's to pin
 * (engine/rule-printer.test.ts).
 */
export function ruleShape(cls: string, theme: ResolvedTheme | string = defaultTheme()): RuleShape {
	const shapes = ruleShapes(ruleText(cls, theme) ?? "");
	if (shapes.length !== 1) {
		throw new Error(
			`ruleShape("${cls}") read ${shapes.length} rules; read it with compileClasses().`,
		);
	}
	return shapes[0];
}

// ---------------------------------------------------------------------------
// A class under a variant: its selector off its compiled rule, and a refusal
// off a compile that emits nothing, each against the shipped defaults or the
// theme a stylesheet declares
// ---------------------------------------------------------------------------

/** The theme `css` declares, or the shipped defaults for none. */
const themeFor = (css: string): ResolvedTheme | string => (css === "" ? defaultTheme() : css);

/** The rule text `cls` compiles to against the theme `css` declares, with no warning. */
export function ruleOf(cls: string, css = ""): string {
	const { css: text, codes } = compileClasses([cls], themeFor(css));
	expect(codes, cls).toEqual([]);
	return text;
}

/** The one selector `cls` compiles to against the theme `css` declares, with no warning. */
export function selectorOf(cls: string, css = ""): string {
	const { rules, codes } = compileClasses([cls], themeFor(css));
	expect(codes, cls).toEqual([]);
	expect(rules, cls).toHaveLength(1);
	return rules[0].selector;
}

/** `cls` compiles to no rule, and says so with exactly `codes`. */
export function expectRefused(cls: string, codes: readonly string[] = ["RI-1004"], css = ""): void {
	const result = compileClasses([cls], themeFor(css));
	expect(result.rules, cls).toEqual([]);
	expect(result.codes, cls).toEqual(codes);
}
