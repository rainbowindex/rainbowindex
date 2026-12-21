/**
 * The entry's statements and its opening: each at-rule with the comments above
 * it, what leads the file, where the migrated header goes, how a step replaces
 * or removes a statement, and how the splices made are applied. What is said
 * about the file's top — which comments are its own, which import the header
 * takes the place of, how much of it stays above the translation — is said
 * here, once.
 */

import { trimCSSWhitespace } from "../css/whitespace.js";
import type { AtRule } from "../css/at-rules.js";
import { commentsAbove, commentsIn, firstCode } from "../css/comments.js";
import { isLeadingStatement } from "../css/imports.js";
import { STYLESHEET } from "../css/lexer.js";
import type { Lead, Reading, Splice, Statement } from "./model.js";
import { spliceSpans, type TextSpan } from "../text.js";

function readLead(input: string, rules: readonly AtRule[]): Lead {
	const statements: AtRule[] = [];
	let at = 0;
	for (const rule of rules) {
		if (!isLeadingStatement(rule.name, rule.body !== null)) break;
		if (firstCode(input.slice(at, rule.start)) !== -1) break;
		statements.push(rule);
		at = rule.end;
	}
	const firstInFile = firstCode(input);
	const opening = firstInFile === -1 ? input.length : firstInFile;
	const next = firstCode(input.slice(at));
	const end =
		next === -1
			? input.length
			: statements.length === 0
				? opening
				: commentsAbove(input, at, at + next);
	return { statements, opening, end };
}

/** Each at-rule of `input`, with the comments directly above it. */
function readStatements(input: string, rules: readonly AtRule[], lead: Lead): Statement[] {
	let previousEnd = 0;
	return rules.map((rule) => {
		// The file's opening comments belong to no statement, and nothing in the
		// lead belongs to what follows it.
		const floor = rule.start < lead.end ? lead.opening : lead.end;
		const withComments = Math.max(commentsAbove(input, previousEnd, rule.start), floor);
		previousEnd = rule.end;
		return {
			rule,
			comments: commentsIn(input.slice(withComments, rule.start), STYLESHEET).map((c) => c.text),
			withComments,
		};
	});
}

/** What the read of an entry's at-rules starts from. */
export interface Opening {
	readonly lead: Lead;
	/** Each at-rule of the input, with the comments above it, in source order. */
	readonly statements: readonly Statement[];
	/** The first import that leads the file, the one the header is placed by. */
	readonly firstImport: AtRule | undefined;
}

/** The lead of `input`, its statements, and the import the header is placed by. */
export function readOpening(input: string, rules: readonly AtRule[]): Opening {
	const lead = readLead(input, rules);
	return {
		lead,
		statements: readStatements(input, rules, lead),
		firstImport: lead.statements.find((rule) => rule.name === "import"),
	};
}

/**
 * Where the header goes in the input, and where what stays above the
 * translation ends, once the steps have made their `splices`.
 *
 * The lead stays above the translation. A file that opens with no leading
 * statement keeps its opening comments on top only when what they sit above is
 * replaced — a splice starts where its code does: above a rule carried through,
 * they are that rule's, and the header goes above both.
 */
export function headerPlacement(
	{ lead, header }: { readonly lead: Lead; readonly header: number },
	splices: readonly Splice[],
): { readonly header: number; readonly end: number } {
	const end =
		lead.statements.length > 0 || splices.some((s) => s.start === lead.opening) ? lead.end : 0;
	return { header: Math.min(header, end), end };
}

/** Replace the statement where it stands; the comments above it stay. */
export function replaceStatement(reading: Reading, statement: Statement, text: string): void {
	reading.splices.push({ start: statement.rule.start, end: statement.rule.end, text });
}

/** Take the statement out, with the comments above it. */
export function removeStatement(reading: Reading, statement: Statement): void {
	reading.splices.push({ start: statement.withComments, end: statement.rule.end, text: "" });
}

/**
 * `css` from `from` to `to`, with each span in that range replaced by its text.
 *
 * A span inside an earlier one is skipped. A span taken out with nothing in its
 * place takes its line with it when nothing else is on that line, so a removed
 * statement leaves no blank line behind, and a second run grows none.
 */
export function splice(css: string, splices: readonly Splice[], from = 0, to = css.length): string {
	const spans: TextSpan[] = [];
	let at = from;
	const ordered = [...splices].sort((a, b) => a.start - b.start || b.end - a.end);
	for (const { start, end, text } of ordered) {
		if (start < at || end > to) continue;
		let cut = start;
		let resume = end;
		if (text === "") {
			const lineStart = css.lastIndexOf("\n", start - 1) + 1;
			const lineEnd = css.indexOf("\n", end);
			if (
				lineStart >= at &&
				lineEnd !== -1 &&
				lineEnd < to &&
				trimCSSWhitespace(css.slice(lineStart, start)) === "" &&
				trimCSSWhitespace(css.slice(end, lineEnd)) === ""
			) {
				cut = lineStart;
				resume = lineEnd + 1;
			}
		}
		spans.push({ start: cut, end: resume, text });
		at = resume;
	}
	return spliceSpans(css, spans, from, to);
}
