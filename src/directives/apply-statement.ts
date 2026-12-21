/**
 * The grammar of one `@apply` statement in CSS text, and the classes it applies.
 *
 * Its imports stop at the lexer, the `@apply` group grammar and the class
 * grammar, so it reads no directive parser and nothing in fonts/ (which uses
 * node:crypto): it is safe in a browser.
 */

import {
	CC_BACKSLASH,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	CC_SEMICOLON,
	isCSSWhitespace,
} from "../chars.js";
import { escapeEnd } from "../css/escape.js";
import { cssWords } from "../css/whitespace.js";
import { type LexOptions, walk } from "../css/lexer.js";
import type { Report } from "../report.js";
import { OutputMap } from "../vocabulary/output-map.js";
import { expandApplyBodyGroups } from "./apply-groups.js";
import { walkStylesheet } from "./at-rules.js";
import { isApplyLikeAt } from "./names.js";

/**
 * A `(` PostCSS's tokenizer reads through to its `)` as one token
 * (`RE_BAD_BRACKET`): none of these may follow the `(` before it closes.
 */
const OPAQUE_PARENS_BREAK = /[\r\n"'(/\\]/;

/** One piece of a statement's prelude, as PostCSS's tokenizer cuts it. */
interface PreludePiece {
	kind: "text" | "space" | "comment";
	start: number;
	end: number;
}

/** One `@apply`-like statement in a text. */
export interface ApplyLikeStatement {
	/** Where the statement starts: its `@`. */
	readonly at: number;
	/**
	 * Where reading it stopped: its `;`, the `}` that closes the block it stands
	 * in, the `{` of a block after it, or the text's length when nothing ended
	 * it first.
	 */
	readonly stop: number;
	/**
	 * The half-open span of the statement's class list in the text: from its
	 * first character to its last, as written — comments, spacing and all — so
	 * a caller can splice a rewrite of it back in. Empty for `@apply;`.
	 */
	readonly start: number;
	readonly end: number;
	/** The class list as PostCSS reads the at-rule's `params` (see {@link applyLikeStatements}). */
	readonly body: string;
	/**
	 * Offsets in {@link body} back to offsets in the text, piece by piece — a
	 * dropped comment is the one thing between two pieces — when the caller
	 * asked for positions; null otherwise.
	 */
	readonly map: OutputMap | null;
}

/**
 * Every `@apply`-like statement in `src`, in source order. Its class list is the
 * text the PostCSS plugin reads as the at-rule's `params`, so the engine's own
 * reading of a stylesheet (the classes `compileProject` collects, the RI-1005 it
 * reports, a `@utility` body) names the same classes the plugin applies. With `positions`, each body comes with the map back
 * to the text it was read from.
 *
 * Read the way PostCSS reads an at-rule's prelude:
 *
 * - A statement found inside a comment or a string is not one: the head is
 *   found by the lexer's at-rule walk, never by a pattern over raw text. Its
 *   name ends where PostCSS ends an at-word ({@link AT_WORD_END}).
 * - A string is text, so a `;`, `{` or `}` inside one ends nothing, and
 *   neither does one inside a bracket PostCSS still owes a closer for.
 * - A comment is dropped where whitespace or the list's edge touches it, or
 *   where the text before it ends in `,`. One wedged between two other
 *   characters stays part of its token, exactly as PostCSS's `raw()` builds
 *   `params`: a comment written flush between `flex` and `gap-2` makes one
 *   unknown class of the three, and one inside `bg-[…]` stays in the value.
 *
 * A `{` ends the statement where CSS ends an at-rule's prelude: a semicolon-less
 * `@apply p-4` followed by a nested rule stops at that rule's brace instead of
 * swallowing it as class text.
 */
export function applyLikeStatements(src: string, positions = false): ApplyLikeStatement[] {
	const statements: ApplyLikeStatement[] = [];
	walkStylesheet(src, (name, start, nameEnd, lex) => {
		if (!isApplyLikeAt(src, name, nameEnd)) return undefined;
		const { pieces, end } = readPrelude(src, nameEnd, lex);
		const map = positions ? new OutputMap() : null;
		statements.push({ at: start, stop: end, ...preludeValue(src, pieces, nameEnd, map), map });
		return end;
	});
	return statements;
}

/**
 * The pieces of the prelude starting at `from`, and where the statement ends,
 * read by the rules of the text it stands in (`lex`): a stylesheet's, or a
 * directive body's, where `//` opens a note anywhere.
 */
function readPrelude(
	src: string,
	from: number,
	lex: LexOptions,
): { pieces: PreludePiece[]; end: number } {
	const pieces: PreludePiece[] = [];
	const add = (kind: PreludePiece["kind"], start: number, end: number): void => {
		const last = pieces[pieces.length - 1];
		// Runs of one kind are one piece — except comments, each its own token.
		if (last !== undefined && last.kind === kind && kind !== "comment" && last.end === start) {
			last.end = end;
		} else {
			pieces.push({ kind, start, end });
		}
	};
	// The closers still owed, as PostCSS's `atrule()` keeps them: `(` and `[`
	// owe theirs, a `{` owes one only inside another bracket, and a closer pays
	// only the debt on top. A `(…)` the tokenizer reads whole owes nothing, and
	// nothing inside it opens or closes anything.
	const owed: number[] = [];
	const stop = walk(
		src,
		from,
		(code, i) => {
			if (owed.length === 0) {
				if (code === CC_SEMICOLON || code === CC_BRACE_OPEN || code === CC_BRACE_CLOSE) return true;
			}
			if (code === CC_PAREN_OPEN) {
				const close = src.indexOf(")", i + 1);
				if (close !== -1 && !OPAQUE_PARENS_BREAK.test(src.slice(i + 1, close + 1))) {
					add("text", i, close + 1);
					return close + 1;
				}
				owed.push(CC_PAREN_CLOSE);
			} else if (code === CC_BRACKET_OPEN) owed.push(CC_BRACKET_CLOSE);
			else if (code === CC_BRACE_OPEN) owed.push(CC_BRACE_CLOSE);
			else if (code === owed[owed.length - 1]) owed.pop();
			if (code === CC_BACKSLASH) add("text", i, escapeEnd(src, i));
			else add(isCSSWhitespace(src.charCodeAt(i)) ? "space" : "text", i, i + 1);
			return undefined;
		},
		lex,
		{
			statementStart: false,
			comment: (start, end) => add("comment", start, end),
			string: (start, end) => add("text", start, end),
		},
	);
	return { pieces, end: stop === -1 ? src.length : stop };
}

/**
 * The prelude's text the way PostCSS's `raw()` makes `params` of it: spaces and
 * comments at either edge go, a comment beside a space goes, and so does one
 * after a `,`; every other comment is kept where it stands. With it, the span
 * the text was read from — `[start, end)` of the first and last text pieces,
 * which is `[nameEnd, nameEnd)` when there is none — and, into `map`, where
 * each piece of the text came from.
 */
function preludeValue(
	src: string,
	pieces: PreludePiece[],
	nameEnd: number,
	map: OutputMap | null,
): Pick<ApplyLikeStatement, "start" | "end" | "body"> {
	let first = 0;
	let last = pieces.length - 1;
	while (first <= last && pieces[first].kind !== "text") first++;
	while (last >= first && pieces[last].kind !== "text") last--;
	if (first > last) return { start: nameEnd, end: nameEnd, body: "" };
	let value = "";
	const take = (piece: PreludePiece): void => {
		map?.push(value.length, piece.start, piece.end - piece.start);
		value += src.slice(piece.start, piece.end);
	};
	for (let i = first; i <= last; i++) {
		const piece = pieces[i];
		if (piece.kind !== "comment") {
			take(piece);
			continue;
		}
		const besideSpace = pieces[i - 1].kind === "space" || pieces[i + 1].kind === "space";
		if (!besideSpace && !value.endsWith(",")) take(piece);
	}
	return { start: pieces[first].start, end: pieces[last].end, body: value };
}

/**
 * The classes one `@apply` body applies, as the plugin applies them: its
 * variant groups expanded ({@link expandApplyBodyGroups}), then split on
 * whitespace. `report` hears what the expander finds, with `path`; a caller
 * that reports it elsewhere passes `DISCARD`.
 */
export function applyBodyClasses(body: string, report: Report, path?: string): string[] {
	return cssWords(expandApplyBodyGroups(body, report, path));
}

/**
 * The classes of every `@apply`-like statement in `src`, one list per
 * statement: each body {@link applyLikeStatements} reads, through
 * {@link applyBodyClasses}. Every reader of applied classes — the classes
 * `compileProject` collects, a custom utility's statements — comes through
 * here, so none can read a group or split a list its own way.
 */
export function* applyClassLists(src: string, report: Report, path?: string): Generator<string[]> {
	for (const { body } of applyLikeStatements(src)) {
		const classes = applyBodyClasses(body, report, path);
		if (classes.length > 0) yield classes;
	}
}

/**
 * Expand variant groups inside `@apply` / `@a` bodies in raw CSS, leaving
 * everything else untouched: a splice over {@link applyLikeStatements}, each
 * statement's class list expanded in place and the text between statements
 * copied as written.
 */
export function expandGroupsInStylesheet(css: string, report: Report, path?: string): string {
	let out = "";
	let last = 0;
	for (const { start, end } of applyLikeStatements(css)) {
		const body = css.slice(start, end);
		const expanded = expandApplyBodyGroups(body, report, path);
		if (expanded === body) continue;
		out += css.slice(last, start) + expanded;
		last = end;
	}
	return last === 0 ? css : out + css.slice(last);
}
