/**
 * `@preflight`: which categories of the base styles the build writes, each on
 * or off.
 */

import { diagnostic } from "../diagnostics.js";
import { type PreflightConfig, perPreflightCategory } from "../theme/preflight.js";
import type { DirectiveVariant, PreludeSpec, ResolveContext } from "./foundation.js";
import { aFlag, type OptionSchema, option, readBodyOptions } from "./options.js";
import { settles } from "./rows.js";

/** A preflight category: on or off. */
const category = option(aFlag, (key, value) =>
	diagnostic(
		"RI-1054",
		`Invalid @preflight ${key} "${value}". Use "on" or "off". The entry was ignored.`,
	),
);

const PREFLIGHT_OPTIONS: OptionSchema<PreflightConfig> = {
	options: perPreflightCategory(category),
	unknown: (key, _value, _about, takes) =>
		diagnostic(
			"RI-1054",
			`Unknown @preflight category "${key}". The categories are ${takes()}. The entry was ignored.`,
		),
};

/**
 * `@preflight off;`: every category off. Absolute, so it takes no body, and
 * one is said of and dropped.
 */
const PREFLIGHT_OFF: DirectiveVariant = {
	about: "preflight off",
	keys: "options",
	body: {
		kind: "refused",
		drops: "body",
		say: () =>
			diagnostic(
				"RI-1054",
				"@preflight off takes no body, because it turns every category off. The body was ignored.",
			),
	},
	resolve: settles("preflight", () => perPreflightCategory(false)),
};

/**
 * What `@preflight`'s prelude is: `off`, in any case, as CSS reads a keyword,
 * and any other is reported and read as the bare form.
 */
export const PREFLIGHT_PRELUDE: PreludeSpec = {
	keywords: { off: PREFLIGHT_OFF },
	otherwise: {
		kind: "refuse",
		say: (written) =>
			diagnostic(
				"RI-1054",
				`Unknown @preflight option "${written}". Write \`@preflight;\` for every category, or \`@preflight off;\` for none. It was read as \`@preflight;\`.`,
			),
	},
};

/**
 * Read a `@preflight` directive into the config it leaves.
 *
 * - `@preflight;`             → all on
 * - `@preflight off;`         → all off ({@link PREFLIGHT_PRELUDE})
 * - `@preflight { core: on; forms: off; }` → selective, over the config so far
 *
 * Selective bodies read over the config accumulated from earlier @preflight
 * directives, so `@preflight { forms: off; }` followed by `@preflight {
 * interactive: off; }` disables both. Bare and `off` forms are absolute and
 * reset every flag.
 */
export function readPreflight({ theme, stated, entries, report }: ResolveContext): PreflightConfig {
	// A body of comments alone states no category, as an empty one does.
	if (!stated) return perPreflightCategory(true);
	return { ...theme.preflight, ...readBodyOptions(PREFLIGHT_OPTIONS, entries, report) };
}
