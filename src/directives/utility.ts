/**
 * `@utility` and the utility blocks every scale takes.
 *
 * A custom utility is written three ways, and all three read through
 * {@link parseUtilityDirective}: the named at-rule (`@utility card { … }`), a
 * group of blocks (`@utility { card { … } }`), and a block inside a scale whose
 * names feed one class family — `@rounded { roof-minus-\* { … } }` defines
 * `rounded-roof-minus-*`, so the math sits beside the tokens it reads.
 */

import { trimCSSWhitespace } from "../css/whitespace.js";
import { stopsAt, VALUE_TEXT, walk } from "../css/lexer.js";
import { diagnostic } from "../diagnostics.js";
import { DISCARD, type Report } from "../report.js";
import type { CustomUtility } from "../theme/resolved-theme.js";
import { TAILWIND_VALUE_CALLS } from "../vocabulary/utility-value.js";
import type { BlockEntry, BodyEntry, ScannedEntry } from "./entries/scan.js";
import type { DirectiveVariant, ResolveContext, UtilityBlocks } from "./foundation.js";
import { atEntry, checkName, excerpt, type NameRule } from "./report.js";
import { appends, CUSTOM_UTILITIES, optional, RAW_BODY, readsNamed, readsText } from "./rows.js";

/** Maximum allowed length for @utility body content to prevent unbounded CSS output. */
const MAX_UTILITY_BODY_LENGTH = 10_000;

/**
 * Parse @utility body.
 *
 * ```
 * @utility card { background: var(--color-surface); padding: ... }
 * @utility tab-size-* { tab-size: var(--value); }
 * ```
 *
 * `body` is a named `@utility`'s body, or a block inside a group or a scale,
 * each read from a body whose comments are already gone. The RI-1015 limit
 * measures what the utility holds, the CSS whitespace around it gone, so it
 * reads the same in all three forms.
 *
 * A block's `report` is scoped to the block's entry (report.ts's `atEntry`), so
 * the comment above a block silences the block's name and no other.
 */
function parseUtilityDirective(
	body: string,
	modifier: string,
	report: Report,
): CustomUtility | null {
	const text = trimCSSWhitespace(body);
	if (text.length > MAX_UTILITY_BODY_LENGTH) {
		report.report(
			diagnostic(
				"RI-1015",
				`@utility "${modifier}" body exceeds ${MAX_UTILITY_BODY_LENGTH} characters (${text.length}). Shrink the body. The directive was skipped.`,
			),
		);
		return null;
	}
	const { name, functional } = utilityName(modifier);
	// A name the scanner cannot read back is kept — @a/@apply and inline
	// @source still reach it — and reported.
	if (!checkName(report, name, UTILITY_NAME)) return null;
	warnTailwindValueFunction(modifier, text, report);
	return { name, functional, body: text };
}

/** What a utility's name answers to. */
const UTILITY_NAME: NameRule = {
	subject: "@utility name",
	classBase: true,
	dropped: "utility",
	also: ' A functional utility may also end in "-*".',
};

/** A utility as written — `tab-size-*` — read into its name and whether it is functional. */
function utilityName(written: string): { readonly name: string; readonly functional: boolean } {
	const functional = written.endsWith("-*");
	return { name: functional ? written.slice(0, -2) : written, functional };
}

/**
 * Tailwind's `--value()` / `--modifier()` left in a body, which is neither
 * translated nor CSS.
 *
 * A functional utility here substitutes one thing, `var(--value)`, and has no
 * modifier form at all, so Tailwind's two functions pass through to the output
 * as written and the browser drops the declaration — while the class itself
 * still resolves, which is what makes the loss silent. `migrate tailwind`
 * rewrites what it can and reports the rest, so a body that still reads one has
 * either skipped the migrator or kept a step it was told about.
 *
 * Matched on the call, not the name: `var(--value)` is the substitution and
 * `--value(` the function, so the `(` is the whole of the difference.
 */
function warnTailwindValueFunction(modifier: string, body: string, report: Report): void {
	const found = tailwindValueCall(body);
	if (found === null) return;
	report.report(
		diagnostic(
			"RI-1051",
			`@utility "${modifier}" reads \`${found}\`, which is Tailwind's function for reading a class suffix, not CSS, so the browser drops the declaration. Substitute the suffix with \`var(--value)\`. A theme lookup or a \`/modifier\` needs one @utility per value.`,
		),
	);
}

/**
 * The first `--value(…)` / `--modifier(…)` in a body, as written, or null.
 *
 * A string is skipped, because `content: "--value(integer)"` spells a function
 * rather than calling one. Read to the first `)`, so the message can quote the
 * call: an argument list with a nested call is quoted short rather than not at
 * all. Not through `balancedCalls` (css/calls.ts), which ends at a call that
 * never closes: an unclosed `--value(` is still Tailwind's function, and
 * RI-1051 has to name it.
 */
function tailwindValueCall(body: string): string | null {
	const callAt = (i: number): string | undefined =>
		TAILWIND_VALUE_CALLS.find((name) => body.startsWith(`${name}(`, i));
	// The walk stops at the `-` a call's name starts with.
	const at = walk(body, 0, (_code, i) => callAt(i) !== undefined, VALUE_TEXT, {
		stops: stopsAt("-"),
	});
	if (at === -1) return null;
	const close = body.indexOf(")", at);
	return close === -1 ? `${callAt(at)}(` : body.slice(at, close + 1);
}

/** A utility a body's colon-less block defines, and the block it was lifted from. */
export interface LiftedUtility {
	readonly utility: CustomUtility;
	readonly entry: BlockEntry;
}

/** A `*` standing for itself, rather than escaped as CSS spells it. */
const BARE_STAR_RE = /(?<!\\)\*/g;

/**
 * Lift colon-less `name { … }` blocks out of a directive body's entries.
 *
 * The block uses the `@utility` grammar and the name is namespaced with the
 * family's prefix, so `@shadow { lifted-* { … } }` defines `shadow-lifted-*`.
 * With no prefix, each name stands as written: `@utility { card { … } }` defines
 * `card`.
 *
 * The colon is what separates the two block meanings in the grammar:
 * `key: value { … }` is never a utility, and is left for the directive's own
 * parser to report. `claims` keeps the blocks that are the directive's own
 * entries, where the body holds both; with none, every block is a utility.
 *
 * Returns the entries that are not utility blocks, so the directive's own parser
 * still sees only what it already understood: a block whose name was rejected is
 * lifted out as well, since leaving it behind would only make that parser warn
 * about it twice.
 *
 * A block is one of the body's entries, so its name's diagnostics (RI-1035,
 * RI-1038) span it, and a `ri-disable-next-line` above the block reaches them as
 * it reaches a key. A block's name sits where CSS expects a selector, so a
 * functional name escapes its star, and a bare one is refused.
 */
export function extractUtilityBlocks(
	entries: Iterable<ScannedEntry>,
	{ prefix, claims }: UtilityBlocks,
	report: Report,
): { kept: ScannedEntry[]; utilities: LiftedUtility[] } {
	const utilities: LiftedUtility[] = [];
	const kept: ScannedEntry[] = [];
	for (const entry of entries) {
		if (entry.kind !== "block") {
			kept.push(entry);
			continue;
		}
		if (claims?.(entry.written, entry.block, report)) {
			kept.push(entry);
			continue;
		}
		const about = atEntry(report, entry.at);
		if (entry.written.search(BARE_STAR_RE) !== -1) {
			about.report(
				diagnostic(
					"RI-1035",
					`Invalid @${prefix ?? "utility"} block name "${entry.written}". A block's name sits where CSS expects a selector, so a star is escaped: write \`${entry.written.replace(BARE_STAR_RE, "\\*")} { … }\`. The block was skipped.`,
				),
			);
			continue;
		}
		const name = prefix === null ? entry.name : `${prefix}-${entry.name}`;
		const utility = parseUtilityDirective(entry.block, name, about);
		if (utility) utilities.push({ utility, entry });
	}
	return { kept, utilities };
}

/**
 * `@utility card { … }`: one utility, named by the prelude, whose body is its
 * CSS. The registry row's prelude names this body (`otherwise`), so it is read
 * as text, while the row's own body is a group of blocks
 * ({@link readUtilityGroup}).
 */
export const NAMED_UTILITY: DirectiveVariant = {
	about: "utility",
	body: RAW_BODY,
	keys: "options",
	preludeName: {
		kind: "utility",
		nameOf: (prelude) => {
			const { name } = utilityName(prelude);
			return checkName(DISCARD, name, UTILITY_NAME) ? name : null;
		},
	},
	resolve: appends(
		CUSTOM_UTILITIES,
		readsNamed(
			readsText(({ prelude, raw, report }) =>
				optional(parseUtilityDirective(raw.text, prelude, report)),
			),
		),
	),
};

/**
 * `@utility { card { … } text-shadow { … } }`: a group of blocks, one utility
 * each, named as written. The reading lifts the blocks out as it lifts a
 * scale's (the row's `utilityBlocks`, with no prefix), and the resolver
 * declares their names, so what reaches here is what is not a block: each is stray text,
 * reported about its entry and skipped. A group that states nothing names no
 * utility, and says so.
 *
 * Browsers, PostCSS and Oxfmt read the empty prelude; Biome with its Tailwind
 * directives on does not, since Tailwind's `@utility` takes a name. A file
 * Biome formats keeps the named form.
 */
export function readUtilityGroup({ stated, entries, report }: ResolveContext): readonly string[] {
	if (!stated) {
		report.report(
			diagnostic(
				"RI-1035",
				"@utility names no utility. Write `@utility <name> { … }`, or a group of blocks, `@utility { <name> { … } }`. It was skipped.",
			),
		);
	}
	for (const entry of entries) {
		atEntry(report, entry.at).report(
			diagnostic(
				"RI-1035",
				`@utility group holds "${excerpt(writtenEntry(entry))}", which isn't a \`name { … }\` block. It was skipped.`,
			),
		);
	}
	return [];
}

/** An entry as a message quotes it: its key and value, or its text, and the brace it opens. */
function writtenEntry(entry: BodyEntry): string {
	switch (entry.kind) {
		case "declaration":
			return `${entry.key}: ${entry.value}`;
		case "blocked":
			return `${entry.key}: ${entry.value} { … }`;
		case "unclosed":
			return `${entry.key}: ${entry.value} {`;
		case "stray":
			return entry.text;
		case "unclosed-text":
			return `${entry.text} {`;
		case "block":
			return `${entry.written} { … }`;
	}
}
