/**
 * Compile-time CSS function substitution.
 *
 * - `--alpha(color / opacity)` → `color-mix(in oklab, color opacity%, transparent)`
 * - `--spacing(n)` → `calc(n * var(--spacing))` or `0px` for n=0
 * - `--theme(--var)` → `var(--var)` with build-time validation
 * - `--theme(--var, fallback)` → `var(--var, fallback)`
 * - `--theme(--var inline)` → raw inlined value (for @media contexts)
 */

import { diagnostic } from "../../diagnostics.js";
import { weakMemo } from "../../memo.js";
import { findClosest } from "../../suggest.js";

import type { ResolvedTheme } from "../resolved-theme.js";
import { THEME_VARIABLES, type ThemeName } from "./variables.js";
import { DISCARD, type Report } from "../../report.js";
import { cssWords, trimCSSWhitespace } from "../../css/whitespace.js";
import { readAlpha } from "../../css/alpha.js";
import { mixColorAlpha } from "../color/color-mix.js";
import { readNumber } from "../../css/numbers.js";
import { VALUE_TEXT } from "../../css/lexer.js";
import { splitTopLevel } from "../../css/top-level.js";
import { balancedCalls, rewriteCalls } from "../../css/calls.js";
import { spacingSteps } from "./names.js";

/** A call that triggers CSS function compilation. */
const CSS_FUNCTION_RE = /--(?:alpha|spacing|theme)\(/;

/**
 * Check whether CSS contains any compile-time CSS function calls. The engine
 * asks this of every rule it compiles, nearly all of which read a `var(--…)`,
 * so it is one regex pass rather than a search per function.
 */
export function hasCSSFunctions(value: string): boolean {
	return CSS_FUNCTION_RE.test(value);
}

// ---------------------------------------------------------------------------
// --alpha(color / opacity)
// ---------------------------------------------------------------------------

/**
 * Compile `--alpha(color / opacity)`. The argument is read by the lexer
 * ({@link rewriteCalls}), so nested parens in both color and opacity
 * (`var(...)`, `calc(...)`) belong to their call.
 *
 * The opacity is read as every alpha is ({@link readAlpha}): a number in any
 * spelling is a clamped percentage, anything else — `var()`, `calc()`, `50x` —
 * is passed through for the browser to resolve, and an empty one keeps the
 * implicit 50/50 mix. A declaration has to hold a value, so where
 * `mixColorAlpha` refuses the mix — the colour is a CSS-wide keyword, which no
 * alpha can modify — the colour the author wrote is what is left. The utility
 * path answers the same refusal by emitting no rule at all, which is the only
 * difference: there the whole class can be withdrawn, here only the wrapper
 * can.
 */
function compileAlpha(value: string): string {
	return rewriteCalls(value, "--alpha", ({ inner }) => {
		// The last `/` outside parentheses, strings and escapes separates the
		// color from the opacity — a `/` inside `rgb(0 0 0 / 50%)` is the color's.
		const parts = splitTopLevel(inner, "/", VALUE_TEXT);
		if (parts.length === 1) return null;
		const color = trimCSSWhitespace(parts.slice(0, -1).join("/"));
		const opacity = trimCSSWhitespace(parts[parts.length - 1]);
		return mixColorAlpha(color, readAlpha(opacity)) ?? color;
	});
}

// ---------------------------------------------------------------------------
// --spacing(n)
// ---------------------------------------------------------------------------

/**
 * Compile `--spacing(n)`, where `n` is a CSS `<number>` (css/numbers.ts). A
 * nested group in the argument (`--spacing(calc(2 + 3))`) is part of it. A
 * non-numeric argument is left as written; {@link warnUnresolvedSpacing} reports
 * what is still left once every pass has run.
 */
function compileSpacing(value: string): string {
	return rewriteCalls(value, "--spacing", ({ inner }) => {
		const number = readNumber(inner);
		if (number === null) return null;
		return number === 0 ? "0px" : spacingSteps(inner);
	});
}

/**
 * RI-2005 for each `--spacing()` a compile leaves in its result. Reported
 * after the passes rather than inside one: an argument another function
 * supplies, such as `--spacing(--theme(--z-modal inline))`, is not a number
 * until `--theme()` has run, and a warning raised on the first pass said that
 * a call which then resolved was left unchanged.
 */
function warnUnresolvedSpacing(value: string, report: Report): void {
	for (const { inner } of balancedCalls(value, "--spacing")) {
		if (readNumber(inner) !== null) continue;
		report.report(
			diagnostic(
				"RI-2005",
				`--spacing(${inner}) received a non-numeric argument and was left unchanged. Only literal numbers are supported (e.g., --spacing(4)). For dynamic values, use calc(${inner} * var(--spacing)) directly.`,
			),
		);
	}
}

// ---------------------------------------------------------------------------
// The theme's variables
// ---------------------------------------------------------------------------

/**
 * The variables a theme writes: each name → the literal `--theme(… inline)`
 * writes for it, or null for a variable that exists but whose value a pipeline
 * computes — a colour, a font slot — so inline mode cannot write it.
 *
 * The theme's own table of its variables ({@link THEME_VARIABLES}), flattened
 * in the order `:root` writes them, and read by the lookup and the suggestions
 * alike, so `--theme()` cannot accept a name it would not suggest, suggest one
 * it would not accept, or know a name `:root` never writes. A colour is listed
 * by the variables it has: its canonical stops, or its one variable, or nothing
 * for a keyword; every other stop of a ramp is the lookup's rule
 * ({@link themeVariable}).
 *
 * Built once per theme object ({@link weakMemo}): `resolveDirectives()` makes
 * one per compilation, so the map lives exactly as long as that pass and goes
 * with the theme.
 */
const themeVariables = weakMemo((theme: ResolvedTheme): ReadonlyMap<string, string | null> => {
	const vars = new Map<string, string | null>();
	for (const family of THEME_VARIABLES) {
		for (const { name, value } of family.variables(theme)) vars.set(name, value);
	}
	return vars;
});

/**
 * The theme's answer for one variable name, or `undefined` for a name it does
 * not answer: a variable a row lists, or a name a row answers beyond those
 * (theme/tokens/variables.ts, `beyond`) — any stop of a ramp, a fluid family bound.
 */
function themeName(theme: ResolvedTheme, varName: string): ThemeName | undefined {
	const literal = themeVariables(theme).get(varName);
	if (literal !== undefined) return { reference: `var(${varName})`, literal };
	for (const family of THEME_VARIABLES) {
		if (!varName.startsWith(`--${family.prefix}-`)) continue;
		const answer = family.beyond?.(theme, varName);
		if (answer !== undefined) return answer;
	}
	return undefined;
}

/** The nearest variable name the theme writes, for a "Did you mean" hint. */
function suggestionHint(theme: ResolvedTheme, varName: string): string {
	const suggestion = findClosest(varName, themeVariables(theme).keys());
	return suggestion === null ? "" : ` Use "${suggestion}".`;
}

// ---------------------------------------------------------------------------
// --theme(key) / --theme(key, fallback) / --theme(key inline)
// ---------------------------------------------------------------------------

/** What one `--theme(...)` call's argument, read by the lexer, compiles to. */
function resolveThemeArgs(trimmed: string, theme: ResolvedTheme, report: Report): string {
	// A fallback follows the first comma outside parentheses and strings:
	// --theme(--color-red-500, blue). Split first: the modifier is a word of the
	// name, never of the fallback, so `--theme(--display, inline)` keeps its
	// fallback.
	const [head, ...fallback] = splitTopLevel(trimmed, ",", VALUE_TEXT);
	if (fallback.length > 0) {
		return `var(${trimCSSWhitespace(head)}, ${trimCSSWhitespace(fallback.join(","))})`;
	}

	// The `inline` modifier: --theme(--breakpoint-md inline), after any CSS
	// whitespace.
	const words = cssWords(head);
	if (words.length === 2 && words[1] === "inline") {
		const varName = words[0];
		const known = themeName(theme, varName);
		if (known !== undefined && known.literal !== null) return known.literal;
		// Inline mode must resolve — var() won't work in @media contexts. A
		// colour or a font variable cannot be inlined because its value is
		// computed by the generation pipeline; every other failure is a name the
		// theme does not write.
		const reason =
			known !== undefined
				? " Color and font variables can't be inlined, because their values are computed dynamically. Use var() instead, or use inline mode only with scalar theme values such as breakpoints, spacing and text sizes."
				: " The variable doesn't exist in the current theme.";
		const hint = known === undefined ? suggestionHint(theme, varName) : "";
		report.report(
			diagnostic(
				"RI-2002",
				`Couldn't inline value for theme function: ${varName}.${hint}${reason} Inline mode requires the variable to be resolvable at build time.`,
			),
		);
		// Always fall back to var() rather than throwing: the declaration keeps a
		// value, and the warning says what it could not be.
		return `var(${varName})`;
	}

	// Simple: --theme(--color-red-500), validated against what the theme answers.
	// A fluid family bound `:root` never declares is answered with the expression
	// the fluid utilities read it through, not a bare `var()` of a variable
	// nothing declares.
	const varName = trimmed;
	const known = themeName(theme, varName);
	if (known !== undefined) return known.reference;
	report.report(
		diagnostic(
			"RI-2001",
			`Couldn't resolve value for theme function: ${varName}. ` +
				`The variable doesn't exist in the current theme.${suggestionHint(theme, varName)} ` +
				`Add a fallback value, such as --theme(${varName}, <fallback>), or define the variable in your directives.`,
		),
	);
	return `var(${varName})`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Maximum substitution passes to prevent infinite expansion if a --theme()
 * value itself contains --theme() or other CSS function calls. A chain settles
 * one hop a pass, so this is also the longest chain that resolves.
 */
export const MAX_CSS_FUNCTION_DEPTH = 5;
/** Maximum output size (1 MB) to prevent theme value expansion from producing
 *  excessively large CSS output. */
const MAX_CSS_FUNCTION_OUTPUT_SIZE = 1_048_576;

/**
 * Compile all CSS function calls in a property value.
 * Processes --alpha(), --spacing(), and --theme() at build time. Every warning
 * is reported to `report`, the build's own stream, where `ri-disable` and
 * every surface's reporting reach it: a numbered diagnostic never goes to the
 * console.
 */
export function compileCSSFunctions(value: string, theme: ResolvedTheme, report: Report): string {
	if (!hasCSSFunctions(value)) return value;
	let result = value;
	let passes = 0;
	for (; passes < MAX_CSS_FUNCTION_DEPTH; passes++) {
		const next = substitutionPass(result, theme, report);
		if (next === result) break;
		if (next.length > MAX_CSS_FUNCTION_OUTPUT_SIZE) {
			report.report(
				diagnostic(
					"RI-2010",
					`CSS function output exceeds ${MAX_CSS_FUNCTION_OUTPUT_SIZE} byte limit after ${passes + 1} passes. Theme values may be expanding to excessive size. Returning last stable result.`,
				),
			);
			break;
		}
		result = next;
	}
	// Out of passes, and not because the value settled: a chain that resolves on
	// the last pass converged, so the question is whether one more would still
	// change it. That pass is only asked, never kept, and what it would report
	// is not said.
	if (passes === MAX_CSS_FUNCTION_DEPTH && substitutionPass(result, theme, DISCARD) !== result) {
		report.report(
			diagnostic(
				"RI-2009",
				`CSS function substitution hasn't converged after ${MAX_CSS_FUNCTION_DEPTH} passes. ` +
					`The value may contain circular or deeply nested function calls: "${value.slice(0, 100)}${value.length > 100 ? "…" : ""}"`,
			),
		);
	}
	warnUnresolvedSpacing(result, report);
	return result;
}

/**
 * One pass of every function over `value`. --theme() runs first because it is
 * the one function whose result can feed the others: an inlined value is text
 * the theme wrote. The others then see what it resolved to — `--alpha(red /
 * --theme(--opacity-dim inline))` mixes a number rather than passing the call
 * through — and a chain resolves in one pass per hop.
 */
function substitutionPass(value: string, theme: ResolvedTheme, report: Report): string {
	const themed = rewriteCalls(value, "--theme", ({ inner }) =>
		resolveThemeArgs(inner, theme, report),
	);
	return compileSpacing(compileAlpha(themed));
}
