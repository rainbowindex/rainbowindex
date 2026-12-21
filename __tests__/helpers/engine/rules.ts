/**
 * Classes compiled the way markup is compiled — variants, `!` and cascade
 * order included — and the one rule a class compiles to, read back.
 *
 * Every reader takes its theme as a {@link ThemeSource}: a resolved theme, or
 * the CSS that declares one, `""` being the shipped defaults. The single-class
 * readers refuse a class that warns by throwing (`quiet`), naming the warning:
 * the warning is either the test's subject, which {@link compileClasses}
 * returns, or a mistake in the fixture.
 */

import { expect } from "vitest";
import {
	type CompilationResult,
	type CompileOptions,
	createCompiler,
} from "../../../src/engine/index.js";
import { utilitiesCSS } from "../../../src/compile/assembly.js";
import { propertyBlock } from "../../../src/css/print.js";
import { type RuleShape, ruleShapes } from "./compiled-css.js";
import { type Heard, heard, quiet } from "../kit/diagnostics.js";
import { asTheme, type ThemeSource } from "./theme.js";

/**
 * A compile's rules as one stylesheet text, for the assertions that read the
 * emitted CSS rather than one rule. Joined by assembly's own reader
 * (`utilitiesCSS`), so a substring that holds here holds in the output, and
 * the position of one rule's text against another's is its emission order.
 */
export function rulesOf(result: Pick<CompilationResult, "rules">): string {
	return utilitiesCSS(result);
}

/** A compile's result, with its rules as one text, its `@property` rules printed, and what it reported. */
export interface CompiledClasses extends CompilationResult, Heard {
	/** The rules' text, joined as {@link rulesOf} joins it. `keyframes` and `properties` are apart. */
	readonly css: string;
	/** Each of the result's `registrations` as the `@property` rule assembly prints. */
	readonly properties: readonly string[];
	/** Each rule's selector, in emission order, as the result holds it. */
	readonly selectors: readonly string[];
}

/**
 * Compile `classes` the way markup is compiled against `theme` ({@link asTheme}).
 * A fresh compiler per call, as an isolated build gets. Every warning is on the
 * result; none throws.
 */
export function compileClasses(
	classes: Iterable<string>,
	theme: ThemeSource = "",
	options?: CompileOptions,
): CompiledClasses {
	const result = createCompiler().compile(classes, asTheme(theme), options);
	return {
		...result,
		css: rulesOf(result),
		properties: result.registrations.map(propertyBlock),
		selectors: result.rules.map((rule) => rule.selector),
		...heard(result),
	};
}

/**
 * The text of the one rule `cls` compiles to, or null when it compiles to none.
 * A class that warns, or compiles to more than one rule, throws: read it with
 * {@link compileClasses}, which returns both.
 */
export function compiledRuleText(cls: string, theme: ThemeSource = ""): string | null {
	const compiled = compileClasses([cls], theme);
	const { rules } = quiet(`compiledRuleText("${cls}")`, "compileClasses()", compiled, compiled);
	if (rules.length > 1) {
		throw new Error(
			`compiledRuleText("${cls}") compiled to ${rules.length} rules; read it with compileClasses().`,
		);
	}
	return rules[0]?.css ?? null;
}

/**
 * The one rule `cls` compiles to, as what it says ({@link RuleShape}): the
 * at-rules around it, its selector and its declarations, however the printer
 * spaced them. A class that warns, or compiles to no rule or to more than one
 * block, throws. How a rule is printed is the printer's suite's to pin.
 */
export function ruleShape(cls: string, theme: ThemeSource = ""): RuleShape {
	const shapes = ruleShapes(compiledRuleText(cls, theme) ?? "");
	if (shapes.length !== 1) {
		throw new Error(
			`ruleShape("${cls}") read ${shapes.length} rules; read it with compileClasses().`,
		);
	}
	return shapes[0];
}

/**
 * The selector of the one rule `cls` compiles to, whitespace as the printer's
 * reading normalizes it ({@link ruleShape}). Throws as `ruleShape` does.
 */
export function selectorOf(cls: string, theme: ThemeSource = ""): string {
	return ruleShape(cls, theme).selector;
}

/** `cls` compiles to no rule, and says so with exactly `codes`. */
export function expectRefused(
	cls: string,
	codes: readonly string[] = ["RI-1004"],
	theme: ThemeSource = "",
): void {
	const result = compileClasses([cls], theme);
	expect(result.rules, cls).toEqual([]);
	expect(result.codes, cls).toEqual(codes);
}
