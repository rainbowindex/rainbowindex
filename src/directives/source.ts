/**
 * `@source`: where the markup scanner looks for classes, or a list of classes
 * written inline.
 *
 * ```
 * @source "./src/**\/*.{ts,tsx}";
 * @source not "./node_modules/**\/*";
 * @source inline("underline text-red-500");
 * ```
 */

import { classTokens } from "../chars.js";
import { wholeCall } from "../css/calls.js";
import { keyword } from "../css/keywords.js";
import { readString } from "../css/lexer.js";
import { topLevelCSSWords } from "../css/top-level.js";
import { diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import type { SourceDirective } from "../theme/resolved-theme.js";
import type { BodyRefused, ResolveContext } from "./foundation.js";

/** RI-1055 for a `@source` written some way its grammar does not take. */
function malformedDiagnostic(written: string) {
	return diagnostic(
		"RI-1055",
		`Malformed @source "${written}". Write a quoted pattern, as in \`@source "./src/**/*.tsx";\`, \`not\` and a quoted pattern, or \`inline("underline text-brand-500")\`. The directive was skipped.`,
	);
}

/** {@link malformedDiagnostic}, reported: the directive is skipped. */
function malformed(written: string, report: Report): null {
	report.report(malformedDiagnostic(written));
	return null;
}

/**
 * The text of the one string `word` is, or null when it is anything more or less:
 * a string, closed by the quote that opened it, as the lexer reads one.
 */
function soleString(word: string): string | null {
	const quote = word[0];
	if (quote !== '"' && quote !== "'") return null;
	const { end, closed } = readString(word, 0);
	return closed && end === word.length ? word.slice(1, -1) : null;
}

/**
 * Read one `@source` prelude: `[not] <string>`, a pattern, or `inline(<string>)`,
 * classes. Everything else is reported (RI-1055) and skipped, because a text
 * read as a positive pattern turns the default scan off. An empty string is a
 * pattern, which the scan refuses (RI-1404).
 */
export function parseSource(prelude: string, report: Report): SourceDirective | null {
	const words = topLevelCSSWords(prelude);
	if (words.length === 0) {
		report.report(
			diagnostic(
				"RI-1055",
				'Malformed @source: it names nothing to scan. Write a pattern, as in `@source "./src/**/*.tsx";`, or classes, as in `@source inline("underline");`. The directive was skipped.',
			),
		);
		return null;
	}
	const negated = keyword(words[0]) === "not";
	const [only, ...extra] = negated ? words.slice(1) : words;
	if (only === undefined || extra.length > 0) return malformed(prelude, report);
	const call = negated ? null : wholeCall(only);
	if (call?.name === "inline") {
		const classes = soleString(call.inner);
		if (classes === null || classTokens(classes).length === 0) {
			report.report(
				diagnostic(
					"RI-1055",
					`Malformed @source "${prelude}". inline() takes one quoted string of classes, as in \`@source inline("underline text-brand-500");\`. The directive was skipped.`,
				),
			);
			return null;
		}
		return { kind: "inline", classes: classTokens(classes) };
	}
	const pattern = soleString(only);
	return pattern === null ? malformed(prelude, report) : { kind: "glob", pattern, negated };
}

/** Whether a prelude is `not inline(…)`, which is no spelling here and has a meaning in Tailwind. */
export function isExcludedInline(prelude: string): boolean {
	const [head, second, ...rest] = topLevelCSSWords(prelude);
	return (
		head !== undefined &&
		keyword(head) === "not" &&
		rest.length === 0 &&
		wholeCall(second ?? "")?.name === "inline"
	);
}

/**
 * A `@source` is its prelude, so a block that holds anything is refused, and
 * the directive with it: the registry row's `refusesBody`.
 */
export const SOURCE_BODY_REFUSED: BodyRefused = {
	refused: true,
	drops: "directive",
	say: (body) => malformedDiagnostic(`{ ${body} }`),
};

/** The registry row's reader: one source onto the theme, naming nothing. */
export function resolveSource({ theme, prelude, report }: ResolveContext): readonly string[] {
	const source = parseSource(prelude ?? "", report);
	if (source) theme.sources = [...theme.sources, source];
	return [];
}
