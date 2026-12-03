/** `@cascade`: the `@layer` the generated output is written in, and their order. */

import { commaList } from "../css/top-level.js";
import { diagnostic } from "../diagnostics.js";
import type { LayerConfig } from "../theme/resolved-theme.js";
import type { ResolveContext } from "./foundation.js";
import { anyValue, listed, type OptionSchema, option, readBodyOptions } from "./options.js";

const CASCADE_KEYS = {
	order: option(anyValue),
	utilities: option(anyValue),
	base: option(anyValue),
};

const CASCADE_OPTIONS: OptionSchema<{ order?: string; utilities?: string; base?: string }> = {
	options: CASCADE_KEYS,
	unknown: (key) =>
		diagnostic("RI-1120", `Unknown @cascade option "${key}". Use ${listed(CASCADE_KEYS, "or")}.`),
};

/**
 * Read a `@cascade` directive into the layer config it states.
 *
 * Simple form:  `@cascade utilities;`  → modifier="utilities", body=""
 * Body form:    `@cascade { order: base, utilities; utilities: utilities; base: base; }`
 */
export function readCascade({ prelude, stated, entries, report }: ResolveContext): LayerConfig {
	// A layer name and a body are one or the other: with both, the body is read
	// and the name dropped.
	if (prelude && !stated) return { mode: "one", name: prelude };
	if (prelude) {
		report.report(
			diagnostic(
				"RI-1120",
				`@cascade takes a layer name or a body, not both. "${prelude}" was ignored and the body was applied.`,
			),
		);
	}
	const read = readBodyOptions(CASCADE_OPTIONS, entries, report);
	return {
		mode: "split",
		order: read.order === undefined ? null : commaList(read.order),
		base: read.base ?? null,
		utilities: read.utilities ?? null,
	};
}
