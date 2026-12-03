/**
 * `ri-disable` comment pragmas — silencing named diagnostics from the CSS.
 *
 * Two forms, both ordinary CSS comments, so nothing new reaches the parser and
 * a stylesheet carrying them stays valid CSS for every other tool:
 *
 * ```css
 * /* ri-disable RI-1124 *\/             — every warning of that code, whole file
 * /* ri-disable-next-line RI-1124 *\/   — the next entry, or the next directive
 * ```
 *
 * One comment may name several codes: `/* ri-disable RI-1124, RI-1122 *\/`.
 *
 * `ri-disable-next-line` resolves at whichever granularity the diagnostic
 * offers. Outside a body it guards the directive that follows. Inside a body it
 * guards the entry that starts next: a diagnostic about an entry spans it, and
 * is matched by where it starts. A diagnostic of the code about the directive as
 * a whole spans the at-rule, and is guarded for the whole directive.
 *
 * {@link readSuppression} is the whole of that policy for one CSS input; the
 * sink (`DiagnosticSink`, sink.ts) asks it about every diagnostic it is given.
 */

import { CSS_WHITESPACE_CHARS, CSS_WHITESPACE_CLASS, trimCSSWhitespace } from "../chars.js";
import { commentsIn } from "../css/comments.js";
import { DIRECTIVE_TEXT } from "../css/lexer.js";
import type { Span } from "../css/top-level.js";
import { DEV_ONLY_CODES, type RiCode } from "../diagnostic-codes.generated.js";
import { type Diagnostic, diagnostic, severityForCode } from "../diagnostics.js";
import { collect, type Report } from "../report.js";
import { walkDirectives } from "./at-rules.js";
import { nextEntryStart } from "./entries/scan.js";
import { DIRECTIVE_TYPES } from "./names.js";

const CODE_LIST_RE = new RegExp(
	String.raw`^[${CSS_WHITESPACE_CHARS},]*(?:RI-\d{4}[${CSS_WHITESPACE_CHARS},]*)+$`,
);
const CODE_RE = /RI-\d{4}/g;

/**
 * A pragma: a comment that reads `ri-disable` or `ri-disable-next-line`, then
 * its codes. `\s` after the word keeps the two forms apart.
 */
const PRAGMA_RE = new RegExp(
	String.raw`^\/\*${CSS_WHITESPACE_CLASS}*ri-disable(-next-line)?${CSS_WHITESPACE_CLASS}+([^*]*?)${CSS_WHITESPACE_CLASS}*\*\/$`,
);

/** A pragma comment, read where it stands. */
interface Pragma {
	readonly nextLine: boolean;
	/** The codes as written, before {@link parseCodes} reads them. */
	readonly codes: string;
	/** Offset of the comment's first character. */
	readonly start: number;
	/** Offset just past the comment's closing `*​/`. */
	readonly end: number;
}

/**
 * The pragmas in `css`, read from the comments the compiler reads: outside a
 * directive the stylesheet's, inside one its own text's, where `//` opens a
 * note anywhere. So a pragma spelled inside a string —
 * `content: "/* ri-disable RI-1124 *\/"` — or inside another comment is text,
 * and silences nothing.
 */
function pragmasIn(css: string): Pragma[] {
	const pragmas: Pragma[] = [];
	if (!css.includes("ri-disable")) return pragmas;
	const read = (text: string, start: number): void => {
		const match = PRAGMA_RE.exec(text);
		if (match === null) return;
		pragmas.push({
			nextLine: match[1] !== undefined,
			codes: match[2],
			start,
			end: start + text.length,
		});
	};
	walkDirectives(css, DIRECTIVE_TYPES, {
		directive: ({ start, end }) => {
			for (const comment of commentsIn(css.slice(start, end), DIRECTIVE_TEXT)) {
				read(comment.text, start + comment.start);
			}
		},
		comment: (start, end) => read(css.slice(start, end), start),
	});
	return pragmas;
}

/** Whether the author's `ri-disable` comments silence a diagnostic: what the sink asks. */
export type Suppression = (found: Diagnostic) => boolean;

/**
 * An error (RI-0xxx, RI-2xxx — `severityForCode`) is never silenceable. It
 * reports a broken build or a broken call, not a style choice, and a
 * stylesheet that could hide it would hide the reason the build failed.
 */
export function isSuppressible(code: string): boolean {
	return severityForCode(code) === "warning";
}

/** Where an `ri-disable` comment can reach a diagnostic: the line after it, or the whole file. */
export type SuppressionScope = "line" | "file";

/**
 * Codes that never enter the warning stream a comment filters, though they are
 * warnings (docs/diagnostics.md, "Comments don't reach these either"): the 16xx
 * codes that throw, the dev-only console messages, what the entry lookup finds
 * about the project, and what a command or a plugin says outside the compile.
 */
const OUTSIDE_THE_STREAM: ReadonlySet<string> = new Set<RiCode>([
	// Thrown.
	"RI-1605",
	"RI-1606",
	"RI-1611",
	"RI-1613",
	"RI-1621",
	"RI-1622",
	"RI-1623",
	"RI-1624",
	"RI-1625",
	"RI-1626",
	"RI-1627",
	// Dev-only, to the console.
	...DEV_ONLY_CODES,
	// The entry lookup's, about the project.
	"RI-1619",
	"RI-1620",
	// Said by a command or a plugin, outside the compile.
	"RI-1009",
	"RI-1602",
	"RI-1603",
	"RI-1604",
]);

/**
 * Where an `ri-disable` comment can silence `code`: none for one it cannot
 * ({@link isSuppressible}, and the codes that never reach the comments); the
 * file-wide comment alone for a scanner (14xx) or a typography-utility (15xx)
 * warning, which is about a class in a source file and has no position in the
 * stylesheet for a line comment to stand above; both for every other code,
 * which points at the directive or the entry it is about. What an editor offers
 * as quick fixes, so it never offers a comment that does nothing.
 */
export function suppressionScopes(code: string): readonly SuppressionScope[] {
	if (!isSuppressible(code) || OUTSIDE_THE_STREAM.has(code)) return [];
	if (/^RI-1[45]\d\d$/.test(code)) return ["file"];
	return ["line", "file"];
}

/** Read the `RI-NNNN` codes out of one pragma's argument list. */
function parseCodes(raw: string, report: Report): string[] {
	if (!CODE_LIST_RE.test(raw)) {
		report.report(
			diagnostic(
				"RI-1040",
				`Unreadable ri-disable comment "${trimCSSWhitespace(raw)}". Name one or more codes such as "RI-1124", separated by commas. The comment was ignored.`,
			),
		);
		return [];
	}
	const out: string[] = [];
	for (const match of raw.matchAll(CODE_RE)) {
		const code = match[0];
		if (!isSuppressible(code)) {
			report.report(
				diagnostic(
					"RI-1040",
					`ri-disable can't silence "${code}". RI-00xx and RI-20xx report a broken build or a broken call, not a style choice. The code was ignored.`,
				),
			);
			continue;
		}
		out.push(code);
	}
	return out;
}

/** The codes the file-wide pragmas silence; a code a comment cannot silence is reported (RI-1040). */
function fileCodes(pragmas: readonly Pragma[], report: Report): Set<string> {
	const codes = new Set<string>();
	for (const pragma of pragmas) {
		if (pragma.nextLine) continue;
		for (const code of parseCodes(pragma.codes, report)) codes.add(code);
	}
	return codes;
}

/**
 * What the file-wide `ri-disable` comments of `css` silence, for a caller with
 * no directive spans; a code a comment cannot silence is reported (RI-1040).
 */
export function parseFileDisables(css: string, report: Report): Suppression {
	const codes = fileCodes(pragmasIn(css), report);
	return ({ code }) => codes.has(code);
}

/** What the `ri-disable-next-line` comments aimed at one directive silence. */
interface DirectiveGuard {
	/** Codes a comment before the directive silences in all of it. */
	readonly whole: Set<string>;
	/** Codes a comment inside the body names, each with where the entries after such a comment start. */
	readonly entries: Map<string, Set<number>>;
}

/**
 * Every `ri-disable` comment in one CSS input, as the {@link Suppression} the
 * sink applies, and the RI-1040s reading them raised — held back for the
 * caller to report after the warnings they may silence, which is where a
 * reader expects them. File-wide comments are read first.
 *
 * `spans` are the input's directives, in order; they do not overlap. A
 * `ri-disable-next-line` outside every one of them guards the directive that
 * starts next, and one inside a body guards the entry that follows it there.
 *
 * The resolver reads no comment, and gives every diagnostic about an entry the
 * entry's span, for the sink to match here.
 */
export function readSuppression(
	css: string,
	spans: readonly Span[],
): { readonly suppression: Suppression; readonly problems: readonly Diagnostic[] } {
	const heard = collect();
	const pragmas = pragmasIn(css);
	const file = fileCodes(pragmas, heard);
	const guards = spans.map((): DirectiveGuard => ({ whole: new Set(), entries: new Map() }));
	const directiveHolding = (offset: number): number =>
		spans.findIndex(([start, end]) => offset >= start && offset < end);
	for (const pragma of pragmas) {
		if (!pragma.nextLine) continue;
		const enclosing = directiveHolding(pragma.start);
		const target = enclosing !== -1 ? enclosing : spans.findIndex(([start]) => start >= pragma.end);
		const codes = parseCodes(pragma.codes, heard);
		if (target === -1) continue;
		const guard = guards[target];
		for (const code of codes) {
			if (enclosing === -1) {
				guard.whole.add(code);
				continue;
			}
			const starts = guard.entries.get(code) ?? new Set<number>();
			guard.entries.set(code, starts);
			starts.add(nextEntryStart(css, pragma.end));
		}
	}
	const suppression: Suppression = (found) => {
		if (file.has(found.code)) return true;
		// A span in another file is no offset in this stylesheet.
		if (found.span === null || found.file !== undefined) return false;
		// A diagnostic stands in the directive whose span holds its start: a
		// resolver warning carries its entry's span or its directive's, a parse
		// warning the span of what it is about.
		const start = found.span[0];
		const index = directiveHolding(start);
		const guard = guards[index];
		if (guard === undefined) return false;
		if (guard.whole.has(found.code)) return true;
		const starts = guard.entries.get(found.code);
		return starts !== undefined && (start === spans[index][0] || starts.has(start));
	};
	return { suppression, problems: heard.found };
}
