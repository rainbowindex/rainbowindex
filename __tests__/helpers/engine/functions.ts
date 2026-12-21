/**
 * The compile-time CSS functions — `--alpha()`, `--spacing()`, `--theme()` —
 * compiled in one value, the way the kit reads every other stage.
 *
 * `compileCSSFunctions` reports to a `Report` it is handed. The loud reader
 * hands back what the call reported as fields ({@link compileFunctions}), and
 * the quiet one throws on a warning ({@link functionValue}), as `resolveClass`
 * and `declsOf` do for a class. A `--theme()` the theme refuses is asserted by
 * its codes ({@link themeRefuses}), never by a value that stands for any
 * warning at all.
 */

import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { compileCSSFunctions } from "../../../src/theme/tokens/functions.js";
import { type Hearing, hearing, quiet } from "../kit/diagnostics.js";
import { shippedDefaults } from "./theme.js";

/**
 * Compile the CSS function calls in `value` against `theme`; what the call
 * reported is on the result, in order.
 *
 *     expect(compileFunctions("--spacing(abc)")).toMatchObject({ value: "--spacing(abc)", codes: ["RI-2005"] });
 */
export function compileFunctions(
	value: string,
	theme: ResolvedTheme = shippedDefaults(),
): Hearing<string> {
	return hearing((report) => compileCSSFunctions(value, theme, report));
}

/**
 * The compiled `value`, for a test that asserts the value and that it compiled
 * quietly. A value whose call warns throws: assert on the warning through
 * {@link compileFunctions}, which returns it.
 *
 *     expect(functionValue("--spacing(4)")).toBe("calc(4 * var(--spacing))");
 */
export function functionValue(value: string, theme: ResolvedTheme = shippedDefaults()): string {
	const compiled = compileFunctions(value, theme);
	return quiet(`functionValue("${value}")`, "compileFunctions()", compiled, compiled.value);
}

/** `--theme(name)`, or with `inline` `--theme(name inline)`. */
const themeCall = (name: string, inline: boolean): string =>
	`--theme(${name}${inline ? " inline" : ""})`;

/**
 * The codes `--theme(name)` — with `inline`, `--theme(name inline)` — reports
 * against `theme`, in order: none where the theme answers it, RI-2001 for a
 * name the theme does not know, RI-2002 for one with no literal to inline (a
 * colour, a font slot).
 *
 *     expect(themeRefuses("--font-display--features", theme)).toEqual(["RI-2001"]);
 */
export function themeRefuses(
	name: string,
	theme: ResolvedTheme = shippedDefaults(),
	inline = false,
): readonly string[] {
	return compileFunctions(themeCall(name, inline), theme).codes;
}

/**
 * What `--theme(name)` writes for a variable, or with `inline` what
 * `--theme(name inline)` does. Any warning throws, as {@link functionValue}
 * does — a refusal (RI-2001, RI-2002) among them: assert a refusal's code with
 * {@link themeRefuses}.
 *
 *     expect(themeValue("--breakpoint-md", theme, true)).toBe("48rem");
 */
export function themeValue(
	name: string,
	theme: ResolvedTheme = shippedDefaults(),
	inline = false,
): string {
	const compiled = compileFunctions(themeCall(name, inline), theme);
	return quiet(`themeValue("${name}")`, "themeRefuses()", compiled, compiled.value);
}
