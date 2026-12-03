/**
 * Directive resolution — the parsed directives, merged into one theme.
 *
 * One loop over the directives, each read through its registry row
 * (registry.ts): the body is read once by the row's grammar
 * (body.ts) and the entries handed to the row. Then every
 * row's `finish` — the checks and rewrites that can only run once every
 * directive has merged — and the two probes of the finished theme
 * (shadow-checks.ts): whether a custom utility (RI-1032) or a scale entry
 * (RI-1124) took a built-in's class.
 */

import { trimCSSWhitespace } from "../chars.js";
import { readDirectiveText } from "../css/comments.js";
import { keyword } from "../css/keywords.js";
import { type Diagnostic, diagnostic, placedAt } from "../diagnostics.js";
import { DISCARD, type Report } from "../report.js";
import { defaultTheme } from "../theme/defaults.js";
import type { ResolvedTheme, WritableTheme } from "../theme/resolved-theme.js";
import { readDirectiveBody } from "./body.js";
import { finishedColors } from "./color-entry-value.js";
import { dropShadowedCustomVariants } from "./custom.js";
import { type BodyEntry, nameOf } from "./entries/scan.js";
import {
	type DeclaredName,
	type DirectiveSpec,
	type DirectiveVariant,
	isEntriesBody,
	type ParsedDirective,
	type PreludeSpec,
	type ReportAbout,
	type ThemeDraft,
} from "./foundation.js";
import { DIRECTIVE_TYPE_NAMES, type DirectiveType } from "./names.js";
import { DIRECTIVES } from "./registry.js";
import { aboutEntry, type BodyReport } from "./report.js";
import { warnBuiltinShadows, warnShadowedCustomUtilities } from "./shadow-checks.js";

/**
 * RI-1034, for a modifier the row neither reads nor names: `@shadow card { … }`
 * silently merges into the global shadow scale, which is never what the author
 * meant. The body is still applied (warn, don't drop).
 */
function modifierRefused(
	type: DirectiveType,
	written: string,
	keywords: readonly string[],
): Diagnostic {
	const named = keywords.map((word) => `"${word}"`);
	const only =
		named.length < 2 ? named.join("") : `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`;
	return diagnostic(
		"RI-1034",
		keywords.length > 0
			? `Unknown @${type} modifier "${written}". Only ${only} ${keywords.length === 1 ? "is" : "are"} supported. The modifier was ignored and the body was applied as a regular @${type} block.`
			: `@${type} doesn't take a modifier. "${written}" was ignored and the body was applied globally. Remove the modifier.`,
	);
}

/** The body a prelude keyword names, read as CSS reads a keyword, in any case: `@color DARK` is `@color dark`. */
export function variantOf(prelude: PreludeSpec, written: string): DirectiveVariant | undefined {
	const { keywords } = prelude;
	const word = keyword(written);
	return keywords !== undefined && Object.hasOwn(keywords, word) ? keywords[word] : undefined;
}

/** What a directive's prelude settles, before its body is read. */
interface SettledPrelude {
	/** What the body is read by: the row, or the variant a keyword names. */
	readonly spec: DirectiveSpec | DirectiveVariant;
	/** What a warning about the body names it by: `color dark`, or the directive. */
	readonly about: string;
	/** The prelude the row reads: undefined where it takes none such. */
	readonly prelude: string | undefined;
	/** What is said of a prelude the row takes no such prelude as. */
	readonly refused: Diagnostic | null;
}

/**
 * Settle a directive's prelude against its row: a keyword names a variant, and
 * any other prelude is the row's own (`otherwise: "read"`), names the variant
 * that reads it (`@utility card`), or is refused — with RI-1034, naming the
 * keywords there are, or the row's own sentence — and the body applies without
 * it. Pure: the resolver says `refused` once the body has been read, so a
 * body's warnings come before its prelude's.
 */
function settlePrelude(
	type: DirectiveType,
	row: DirectiveSpec,
	written: string | undefined,
): SettledPrelude {
	const variant = written === undefined ? undefined : variantOf(row.prelude, written);
	if (variant !== undefined) {
		return { spec: variant, about: variant.about, prelude: written, refused: null };
	}
	const { otherwise, keywords = {} } = row.prelude;
	if (written === undefined || otherwise === "read") {
		return { spec: row, about: type, prelude: written, refused: null };
	}
	if (typeof otherwise === "object") {
		return { spec: otherwise, about: otherwise.about, prelude: written, refused: null };
	}
	const refused =
		otherwise === "refuse"
			? modifierRefused(type, written, Object.keys(keywords))
			: otherwise(written);
	return { spec: row, about: type, prelude: undefined, refused };
}

/**
 * Resolve parsed directives into a theme.
 *
 * Every warning the resolver raises goes to `report`, in order, about the
 * directive it is filed under: the one whose body raised it, or — for one
 * raised once every directive has merged (an alias cycle, a slot defined twice,
 * a built-in shadowed) — the one that last declared the name it is about. It
 * carries that directive's span unless it already spans an entry of it, so two
 * directives raising the same text are two places, and two diagnostics
 * (`placeKey`), and a `ri-disable-next-line` above either reaches its own. A
 * directive built by hand carries no span, and neither do its warnings. The
 * theme holds what the directives declare, not what was said about them.
 */
export function resolveDirectives(
	directives: readonly ParsedDirective[],
	report: Report = DISCARD,
): ResolvedTheme {
	// The theme starts as `defaultTheme()` ships it — the shipped colours and
	// spacing base, every named scale empty, dark mode and the preflight at
	// their defaults — so what a reader takes as the default is what the
	// resolver starts from. A fresh copy, because the draft is written to.
	const theme: ThemeDraft = defaultTheme();

	// Directive type → name → the directive and the entry that declared it last.
	const declared = new Map<DirectiveType, Map<string, DeclaredName>>();
	const declare = (
		type: DirectiveType,
		names: Iterable<string>,
		directive: ParsedDirective,
		entries: readonly BodyEntry[] = [],
	): void => {
		let byName = declared.get(type);
		if (byName === undefined) {
			byName = new Map();
			declared.set(type, byName);
		}
		const stated = new Map(entries.map((entry) => [nameOf(entry), entry.at]));
		for (const name of names) byName.set(name, { directive, at: stated.get(name) ?? null });
	};
	// Where a warning about `directive` goes. Each directive has its own, so
	// which directive a warning is filed under is fixed when the report is made,
	// never read off a cursor.
	const fileUnder = (directive: ParsedDirective | undefined): Report => {
		const span = directive?.span;
		return { report: (found) => report.report(span === undefined ? found : placedAt(found, span)) };
	};
	// A warning about a name is about the entry that declared it last, and
	// spans it where its code is entry-precise (report.ts); otherwise its
	// directive.
	const reportAbout: ReportAbout = (type, name, found) => {
		const by = declared.get(type)?.get(name);
		fileUnder(by?.directive).report(aboutEntry(found, by?.at ?? null));
	};

	for (const directive of directives) {
		// The registry is exhaustive over DirectiveType, so every directive has
		// its row; a prelude keyword may name a body of another grammar
		// (`@color dark`, `@fluid text`).
		// An empty prelude is none, as the extractor reads one; a directive built
		// by hand may still carry `""`.
		const { spec, about, prelude, refused } = settlePrelude(
			directive.type,
			DIRECTIVES[directive.type],
			directive.modifier || undefined,
		);
		const report: BodyReport = { directive: about, keys: spec.keys, ...fileUnder(directive) };
		// The body, read once: its comments gone, and where each offset of what is
		// left stands in the stylesheet. What it states is that, trimmed as CSS trims.
		let body = readDirectiveText(directive.body, directive.bodyStart ?? 0);
		const stated = trimCSSWhitespace(body.text);
		if (stated !== "" && !isEntriesBody(spec.body) && spec.body !== "raw") {
			report.report(spec.body.say(stated));
			if (spec.body.drops === "directive") continue;
			body = { text: "", place: body.place };
		}
		const { entries, removals, utilities } = isEntriesBody(spec.body)
			? readDirectiveBody(spec.body, body, report)
			: { entries: [], removals: [], utilities: [] };
		theme.customUtilities = [...theme.customUtilities, ...utilities];
		declare(
			"utility",
			utilities.map((util) => util.name),
			directive,
		);
		if (refused !== null) report.report(refused);
		const names = spec.resolve({
			theme,
			prelude,
			stated: trimCSSWhitespace(body.text) !== "",
			entries,
			raw: spec.body === "raw" ? body : null,
			removals,
			report,
		});
		declare(directive.type, names, directive, entries);
	}

	for (const type of DIRECTIVE_TYPE_NAMES) {
		const row: DirectiveSpec = DIRECTIVES[type];
		row.finish?.(theme, reportAbout);
	}
	const finished: WritableTheme = { ...theme, colors: finishedColors(theme.colors) };
	// Last, on the finished theme: whether a name was the built-ins' can only be
	// answered once every scale has merged and every row has finished.
	warnShadowedCustomUtilities(finished, reportAbout);
	warnBuiltinShadows(finished, declared, reportAbout);
	dropShadowedCustomVariants(finished, reportAbout);

	// Freeze each object-valued field, one level deep, against a mutation that
	// would corrupt caches keyed by theme identity (e.g. the per-theme variant
	// memo in cascade/variants.ts). What a record holds, such as `theme.colors.x`,
	// stays mutable.
	for (const value of Object.values(finished)) {
		if (value !== null && typeof value === "object") Object.freeze(value);
	}
	return Object.freeze(finished);
}
