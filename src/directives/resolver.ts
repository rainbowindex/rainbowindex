/**
 * Directive resolution — the parsed directives, merged into one theme.
 *
 * One loop over the directives: each is read (reading.ts) and its reading
 * merged — the utilities its body lifts appended, its row's `resolve` handed
 * the body, and the names both declare recorded. Then every row's `finish`,
 * the checks and rewrites that can only run once every directive has merged;
 * the two probes of the finished theme, whether a custom utility (RI-1032) or
 * a scale entry (RI-1124) took a built-in's class, which stand here because
 * they reach the utility engine; and every row's `settled`.
 */

import { placedAt, type Span } from "../diagnostics.js";
import { DISCARD, type Report } from "../report.js";
import { defaultTheme } from "../theme/defaults.js";
import type { ResolvedTheme, WritableTheme } from "../theme/resolved-theme.js";
import { finishedColors } from "./color-entry-value.js";
import { nameOf } from "./entries/scan.js";
import type {
	DeclaredName,
	DirectiveSpec,
	ParsedDirective,
	ReportAbout,
	ThemeDraft,
} from "./foundation.js";
import { DIRECTIVE_TYPE_NAMES, type DirectiveType } from "./names.js";
import { type DirectiveReading, readDirective } from "./reading.js";
import { DIRECTIVES } from "./registry.js";
import { aboutEntry } from "./report.js";
import { append, CUSTOM_UTILITIES } from "./rows.js";
import { warnBuiltinShadows, warnShadowedCustomUtilities } from "./builtin-shadowing.js";

/** A name a reading declares, and the entry that states it, or null for one no entry states. */
type Named = readonly [name: string, at: Span | null];

/**
 * Merge one reading into `theme`: the utilities its body lifts, then its row's
 * own. Gives what each declares — the utilities by the blocks they were lifted
 * from, and the row's names by the entry that states each.
 */
function merge(
	theme: ThemeDraft,
	reading: DirectiveReading,
): { readonly utilities: readonly Named[]; readonly names: readonly Named[] } {
	const lifted = reading.utilities.map(({ utility }) => utility);
	append(CUSTOM_UTILITIES, theme, lifted);
	const utilities = reading.utilities.map(({ utility, entry }): Named => [utility.name, entry.at]);
	const at = new Map(reading.entries.map((entry) => [nameOf(entry), entry.at]));
	const names = reading.spec
		.resolve({ ...reading, theme })
		.map((name): Named => [name, at.get(name) ?? null]);
	return { utilities, names };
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
	// The theme starts from `defaultTheme()`, a fresh copy, because the draft
	// is written to.
	const theme: ThemeDraft = defaultTheme();

	// Directive type → name → the directive and the entry that declared it last.
	const declared = new Map<DirectiveType, Map<string, DeclaredName>>();
	const declare = (
		type: DirectiveType,
		directive: ParsedDirective,
		names: Iterable<Named>,
	): void => {
		let byName = declared.get(type);
		if (byName === undefined) {
			byName = new Map();
			declared.set(type, byName);
		}
		for (const [name, at] of names) byName.set(name, { directive, at });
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
		const reading = readDirective(directive, fileUnder(directive));
		if (reading === null) continue;
		const { utilities, names } = merge(theme, reading);
		declare("utility", directive, utilities);
		declare(directive.type, directive, names);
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
	for (const type of DIRECTIVE_TYPE_NAMES) {
		const row: DirectiveSpec = DIRECTIVES[type];
		row.settled?.(finished, reportAbout);
	}

	// Freeze each object-valued field, one level deep, against a mutation that
	// would corrupt caches keyed by theme identity (e.g. the per-theme variant
	// memo in cascade/variants.ts). What a record holds, such as `theme.colors.x`,
	// stays mutable.
	for (const value of Object.values(finished)) {
		if (value !== null && typeof value === "object") Object.freeze(value);
	}
	return Object.freeze(finished);
}
