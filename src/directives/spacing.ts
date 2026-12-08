/** `@spacing`: the base step every spacing utility is a multiple of. */

import { readDimension } from "../css/numbers.js";
import { diagnostic } from "../diagnostics.js";
import { anyValue, type OptionSchema, option, unknownOption } from "./options.js";
import type { BodyReport } from "./report.js";

/** `@spacing { base: 0.25rem; }`, read over the theme's spacing (the registry row's `configures`). */
export const SPACING_OPTIONS: OptionSchema<{ base?: string }> = {
	options: { base: option(anyValue) },
	unknown: unknownOption,
};

/**
 * The units a spacing base is documented to take, after a `<number>` that is
 * not negative: `rem`, `em`, `px` or `%`. A value outside that is reported
 * (RI-1020) and used anyway, as theming.md says — the check is advice, not a
 * gate.
 */
const SPACING_BASE_UNITS: ReadonlySet<string> = new Set(["rem", "em", "px", "%"]);

/** Whether `base` is a length a spacing base is documented to take. */
function isSpacingBase(base: string): boolean {
	const length = readDimension(base, SPACING_BASE_UNITS);
	return length !== null && length.value >= 0;
}

/** RI-1020 for a base the body states that is no length a spacing base takes; it is still used. */
export function checkSpacingBase({ base }: { base?: string }, report: BodyReport): undefined {
	if (base === undefined || isSpacingBase(base)) return;
	report.report(
		diagnostic(
			"RI-1020",
			`Invalid @spacing base value "${base}". Use a CSS length such as "0.25rem" or "4px". The value is still used.`,
		),
	);
}
