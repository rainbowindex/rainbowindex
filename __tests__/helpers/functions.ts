/**
 * The compile-time CSS functions — `--alpha()`, `--spacing()`, `--theme()` —
 * compiled in one value, the way the kit reads every other stage.
 *
 * `compileCSSFunctions` reports to a `Report` it is handed, so a suite that
 * calls it directly makes a `collect()`, threads it through, and has to
 * remember to read it afterwards: a forgotten read passes a test that should
 * have checked the value compiled quietly. Here the loud reader hands back what
 * the call reported as fields ({@link compileFunctions}), and the quiet one
 * throws on a warning ({@link functionValue}), as `resolveClass` and `declsOf`
 * do for a class.
 */

import type { Diagnostic } from "../../src/diagnostics.js";
import { collect } from "../../src/report.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { compileCSSFunctions } from "../../src/theme/functions.js";
import { type Heard, heard, quiet } from "./diagnostics.js";
import { defaultTheme } from "./theme.js";

/** What compiling one value gave: the value, and every diagnostic it reported. */
export interface CompiledFunctions extends Heard {
	readonly value: string;
	/** The diagnostics themselves, for a test whose point is a field besides the code. */
	readonly found: readonly Diagnostic[];
}

/**
 * Compile the CSS function calls in `value` against `theme`; what the call
 * reported is on the result, in order.
 *
 *     expect(compileFunctions("--spacing(abc)")).toMatchObject({ value: "--spacing(abc)", codes: ["RI-2005"] });
 */
export function compileFunctions(
	value: string,
	theme: ResolvedTheme = defaultTheme(),
): CompiledFunctions {
	const report = collect();
	const compiled = compileCSSFunctions(value, theme, report);
	return { value: compiled, found: report.found, ...heard(report) };
}

/**
 * The compiled `value`, for a test that asserts the value and that it compiled
 * quietly. A value whose call warns throws: assert on the warning through
 * {@link compileFunctions}, which returns it.
 *
 *     expect(functionValue("--spacing(4)")).toBe("calc(4 * var(--spacing))");
 */
export function functionValue(value: string, theme: ResolvedTheme = defaultTheme()): string {
	const compiled = compileFunctions(value, theme);
	return quiet(`functionValue("${value}")`, "compileFunctions()", compiled, compiled.value);
}

/**
 * What `--theme(name)` writes for a variable, or with `inline` what
 * `--theme(name inline)` does: null when the call warns, because the theme does
 * not answer the name or, inline, has no literal for it (a colour, a font slot).
 *
 *     expect(themeValue("--breakpoint-md", theme, true)).toBe("48rem");
 */
export function themeValue(
	name: string,
	theme: ResolvedTheme = defaultTheme(),
	inline = false,
): string | null {
	const { value, codes } = compileFunctions(`--theme(${name}${inline ? " inline" : ""})`, theme);
	return codes.length === 0 ? value : null;
}
