/** `@color dark { mode: auto; chroma-boost: 0.015; hue-shift: 0; variant: media; }`: how dark mode is derived and selected. */

import { trimCSSWhitespace } from "../chars.js";
import { wholeCall } from "../css/calls.js";
import { keyword } from "../css/keywords.js";
import { diagnostic } from "../diagnostics.js";
import type { DarkModeConfig, DarkVariantStrategy } from "../theme/dark-mode.js";
import type { ScannedEntry } from "./entries/scan.js";
import type { DirectiveVariant } from "./foundation.js";
import {
	aNumber,
	listed,
	type OptionMessage,
	type OptionSchema,
	oneOf,
	option,
	readBodyOptions,
	writtenAs,
} from "./options.js";
import type { BodyReport } from "./report.js";
import { OPTIONS_BODY, settles } from "./rows.js";

/**
 * Parse the `variant:` value of a `@color dark` block.
 *
 * `media`, `appearance`, or `selector(<sel>)`. The selector is taken as
 * written — anything a browser accepts is legal, and validating CSS selectors
 * here would be a second, worse parser — but it must be non-empty, since an
 * empty one silently disables `dark:` entirely.
 *
 * `selector(…)` is read as CSS reads a call (css/calls.ts): its name in any
 * case, its `(` straight after it, and nothing after the `)` that closes it.
 *
 * The selector may be quoted, and **quoted is the canonical spelling**:
 * `selector(".dark")`. Bare, it is not something Biome's CSS parser can read —
 * it stops at the `.`, and at the `=` of `[data-theme="dark"]` — so a project
 * that formats its stylesheets could not write the strategy at all. A string is
 * an ordinary component value that every parser reads, and the quotes are the
 * grammar's rather than the selector's, so they come off here. The bare form is
 * what 0.7.0 shipped and keeps working.
 */
function parseDarkVariant(value: string): DarkVariantStrategy | undefined {
	if (keyword(value) === "media") return { kind: "media" };
	if (keyword(value) === "appearance") return { kind: "appearance" };
	const call = wholeCall(value);
	if (call?.name !== "selector") return undefined;
	const selector = unquoteSelector(call.inner);
	return selector ? { kind: "selector", selector } : undefined;
}

/** The selector inside `selector( … )`, with the grammar's quotes taken off.
 *  Only a matched pair wraps the whole of it: a quote inside a selector — as in
 *  `[data-theme="dark"]` — is the selector's own and stays. */
function unquoteSelector(inner: string): string {
	const quote = inner[0];
	if ((quote !== '"' && quote !== "'") || inner.length < 2 || !inner.endsWith(quote)) return inner;
	const unquoted = inner.slice(1, -1);
	return unquoted.includes(quote) ? inner : trimCSSWhitespace(unquoted);
}

/** The warning for a `@color dark` number option set to something else. */
const darkNumber: OptionMessage = (key, value) =>
	diagnostic("RI-1127", `Invalid @color dark ${key} "${value}". Use a number.`);

/** `@color dark { mode: auto; chroma-boost: 0.015; hue-shift: 0; variant: media; }` */
const COLOR_DARK_KEYS: OptionSchema<Partial<DarkModeConfig>>["options"] = {
	mode: option(oneOf("auto", "off"), (_key, value) =>
		diagnostic("RI-1127", `Invalid @color dark mode "${value}". Use "auto" or "off".`),
	),
	chromaBoost: writtenAs("chroma-boost", option(aNumber, darkNumber)),
	hueShift: writtenAs("hue-shift", option(aNumber, darkNumber)),
	variant: option(parseDarkVariant, (_key, value) =>
		diagnostic(
			"RI-1111",
			`Invalid @color dark variant "${value}". Use "media", "appearance" or "selector(<sel>)", as in \`selector(".dark")\`.`,
		),
	),
};

const COLOR_DARK_OPTIONS: OptionSchema<Partial<DarkModeConfig>> = {
	options: COLOR_DARK_KEYS,
	unknown: (key) =>
		diagnostic(
			"RI-1104",
			`Unknown @color dark option "${key}". Use ${listed(COLOR_DARK_KEYS, "or")}.`,
		),
};

/**
 * Read a `@color dark` body onto `config`: every option it states, the last
 * one winning, and nothing it cannot read. The two hyphenated keys land on
 * the camel-cased fields they configure (`writtenAs`).
 */
function readColorDark(
	entries: Iterable<ScannedEntry>,
	config: DarkModeConfig,
	report: BodyReport,
): void {
	Object.assign(config, readBodyOptions(COLOR_DARK_OPTIONS, entries, report));
}

/**
 * `@color dark { … }`, the prelude keyword's body: it configures dark mode —
 * `mode`, `chroma-boost`, `hue-shift` and `variant` are options — and nothing
 * in it can be removed.
 */
export const COLOR_DARK: DirectiveVariant = {
	about: "color dark",
	body: OPTIONS_BODY,
	keys: "options",
	resolve: settles(({ theme, entries, report }) =>
		readColorDark(entries, theme.darkConfig, report),
	),
};
