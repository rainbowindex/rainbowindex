/** `@spacing`: the base step every spacing utility is a multiple of. */

import { readDimension } from "../css/numbers.js";
import { diagnostic } from "../diagnostics.js";
import type { ResolveContext } from "./foundation.js";
import { anyValue, listed, type OptionSchema, option, readBodyOptions } from "./options.js";

const SPACING_KEYS = { base: option(anyValue) };

const SPACING_OPTIONS: OptionSchema<{ base?: string }> = {
	options: SPACING_KEYS,
	unknown: (key) =>
		diagnostic(
			"RI-1054",
			`Unknown @spacing option "${key}". @spacing takes ${listed(SPACING_KEYS)}. The entry was ignored.`,
		),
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

/** Read `@spacing { base: 0.25rem; }` onto the theme. */
export function readSpacing({ theme, entries, report }: ResolveContext): void {
	const { base } = readBodyOptions(SPACING_OPTIONS, entries, report);
	if (base === undefined) return;
	if (!isSpacingBase(base)) {
		report.report(
			diagnostic(
				"RI-1020",
				`Invalid @spacing base value "${base}". Use a CSS length such as "0.25rem" or "4px". The value is still used.`,
			),
		);
	}
	theme.spacing = { ...theme.spacing, base };
}
