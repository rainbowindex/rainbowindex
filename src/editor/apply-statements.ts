/**
 * A stylesheet's `@apply` statements as an editor reads them: where each one
 * stands, where its class list is, and every class it applies with the span it
 * is written at — the class list of a stylesheet, positioned the way the
 * scanner positions a class attribute's.
 *
 * Nothing here reads a statement or a group itself. The statement is the one
 * reading every surface takes (directives/apply-statement.ts — `applyLikeStatements`:
 * found by the lexer's at-rule walk, so none sits in a comment or a string,
 * read as PostCSS reads an at-rule's params, with a comment after a `,`
 * dropped), and its classes are the ones the plugin applies
 * (directives/apply-groups.ts — `expandApplyBodyGroups`: parenthesised groups
 * expanded). What this adds is the way back: the expander's offset map, then the statement's own map from
 * its params to the text, which is what lets a hover, a rename or a removal
 * act on exactly the class the build applies, and on nothing the build drops.
 */

import { CSS_WHITESPACE_CHARS } from "../css/whitespace.js";
import { applyLikeStatements } from "../directives/apply-statement.js";
import { expandApplyBodyGroups } from "../directives/apply-groups.js";
import { OutputMap } from "../vocabulary/output-map.js";
import { DISCARD, type Report } from "../report.js";
import type { ClassCandidate } from "../scanner/sinks.js";
import { sourceSpan } from "../scanner/source-span.js";

/**
 * One class an `@apply` list applies, where it is written: the fields of a
 * {@link ClassCandidate} that say what and where. A group member's `value` is
 * expanded (`hover:px-2`), its span is the member as written, and
 * `groupPrefix` and `groups` say where its groups are: the delimiters are the
 * parentheses of `hover:(px-2 py-1)`.
 * There is no origin or call: every class in an `@apply` list is one an author
 * wrote.
 */
export type AppliedClass = Pick<
	ClassCandidate,
	"value" | "start" | "end" | "groupPrefix" | "groups"
>;

/** One `@apply` (or `@a`) statement in a stylesheet. */
export interface ApplyStatement {
	/** Where it starts: its `@`. */
	readonly start: number;
	/**
	 * Where reading it stopped: its `;`, the `}` that closes the block it stands
	 * in, the `{` of a block after it, or the text's length when nothing ended
	 * it — so `css[end]` says which, and a statement still being typed ends at
	 * the end of the text.
	 */
	readonly end: number;
	/**
	 * Its class list, [start, end) from the first character PostCSS reads into
	 * the params to the last: comments and spacing at either edge outside it,
	 * everything between inside. Both at the end of the name for `@apply;`.
	 */
	readonly list: readonly [start: number, end: number];
	/** The classes it applies, in order, each where it is written. */
	readonly classes: readonly AppliedClass[];
}

/** A word of an expansion: a run of anything but CSS whitespace, which is what the plugin splits a list on. */
const WORD_RE = new RegExp(`[^${CSS_WHITESPACE_CHARS}]+`, "g");

/**
 * Every `@apply`-like statement in `css`, in source order, with the classes it
 * applies: exactly the classes `applyClassLists` names for it, in its order,
 * each with its span. `report` hears what expanding the lists finds, RI-1407 to
 * RI-1409, once per statement that raises it.
 */
export function extractApplyStatements(css: string, report: Report = DISCARD): ApplyStatement[] {
	return applyLikeStatements(css, true).map((statement) => {
		const expansion = new OutputMap();
		const expanded = expandApplyBodyGroups(statement.body, report, undefined, expansion);
		const classes: AppliedClass[] = [];
		for (const word of expanded.matchAll(WORD_RE)) {
			const at = sourceSpan(word.index, word[0].length, {
				expansionMap: expansion,
				lineMap: statement.map,
			});
			if (at !== null) classes.push({ value: word[0], ...at });
		}
		return {
			start: statement.at,
			end: statement.stop,
			list: [statement.start, statement.end],
			classes,
		};
	});
}
