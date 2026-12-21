/**
 * The comments in CSS as written, over the walk (css/lexer.ts): where they are,
 * whose they are, and the text with them removed or blanked.
 */

import { CC_NEWLINE, CC_STAR, isCSSWhitespace } from "../chars.js";
import { type BlankOptions, blank } from "../text.js";
import { DIRECTIVE_TEXT, eachTrivia, type LexOptions, STYLESHEET, walk } from "./lexer.js";

/** The comments in `text` as written, each with where it starts. */
export function commentsIn(
	text: string,
	options: LexOptions,
): Array<{ text: string; start: number }> {
	const comments: Array<{ text: string; start: number }> = [];
	eachTrivia(text, options, {
		comment: (start, end) => comments.push({ text: text.slice(start, end), start }),
	});
	return comments;
}

/**
 * Where the comments that belong to the code at `start` begin, or `start` when
 * none do.
 *
 * A comment belongs to the code below it when it sits on a line of its own
 * with no blank line between the two — a run of such comments belongs as a
 * whole. A comment on the line some code ended on is that code's note, and a
 * blank line ends a run: a section heading above a group of rules is not the
 * first rule's.
 *
 * `from` is where the code before `start` ends, or 0; the text in between is
 * all that is read. Whitespace is CSS whitespace ({@link isCSSWhitespace}): a
 * no-break space is a character CSS reads as code, so a comment behind one is
 * on a line with code.
 */
export function commentsAbove(css: string, from: number, start: number): number {
	let run = -1;
	let lineHasCode = from > 0;
	let newlines = 0;
	walk(
		css,
		from,
		(code, i) => {
			if (i >= start) return true;
			if (code === CC_NEWLINE) {
				lineHasCode = false;
				if (++newlines > 1) run = -1;
			} else if (!isCSSWhitespace(code)) {
				run = -1;
				lineHasCode = true;
				newlines = 0;
			}
			return undefined;
		},
		STYLESHEET,
		{
			comment: (commentStart) => {
				if (commentStart >= start) return;
				if (run === -1 && !lineHasCode) run = commentStart;
				newlines = 0;
			},
		},
	);
	return run === -1 ? start : run;
}

/**
 * What a rewrite puts in place of one comment or string, `[start, end)`, or
 * `undefined` to keep it as written.
 */
export type TriviaReplacer = (start: number, end: number) => string | undefined;

/** What a {@link replaceTrivia} puts in place of each comment and each string. */
export interface TriviaReplacers {
	readonly comment?: TriviaReplacer;
	readonly string?: TriviaReplacer;
}

/**
 * `text`, read in the mode `lex`, with its comments, its strings or both
 * replaced, each by what `replace` makes of it — the one rewriter every
 * comment remover and blanker is a case of, so a comment or a string ends
 * where the walk says it does for all of them. `text` itself when nothing was
 * replaced.
 */
export function replaceTrivia(text: string, lex: LexOptions, replace: TriviaReplacers): string {
	let out = "";
	let at = 0;
	const replacing = (replacer: TriviaReplacer | undefined) =>
		replacer === undefined
			? undefined
			: (start: number, end: number): void => {
					const replacement = replacer(start, end);
					if (replacement === undefined) return;
					out += text.slice(at, start) + replacement;
					at = end;
				};
	eachTrivia(text, lex, {
		comment: replacing(replace.comment),
		string: replacing(replace.string),
	});
	return at === 0 ? text : out + text.slice(at);
}

/**
 * The {@link TriviaReplacer} that blanks each span of `text` it is handed
 * ({@link blank}): every offset stays where it was, and with `keepLineBreaks`
 * every line too. What a blanker over {@link replaceTrivia} passes, so none
 * spells its own spaces.
 */
function blankSpan(text: string, options?: BlankOptions): TriviaReplacer {
	return (start, end) => blank(text.slice(start, end), options);
}

/**
 * What a comment starting at `start` leaves when it is taken out: a block
 * comment one space, so the tokens on either side stay apart, and a line
 * comment nothing — the line break after it is the separator, and it stays.
 */
function commentResidue(text: string, start: number): string {
	return text.charCodeAt(start + 1) === CC_STAR ? " " : "";
}

/** `text` without its comments, each leaving its {@link commentResidue}. */
export function withoutComments(text: string, options: LexOptions): string {
	// No `/`, no comment of either kind; this runs on every directive body.
	if (!text.includes("/")) return text;
	return replaceTrivia(text, options, { comment: (start) => commentResidue(text, start) });
}

/**
 * A directive's text without its comments — its prelude, or its body before a
 * body reader takes it apart. Directive text reads `//` as a comment wherever
 * it stands outside a string or parentheses ({@link LineComments}), which is
 * the whole of the difference from a stylesheet.
 */
export function stripDirectiveComments(text: string): string {
	return withoutComments(text, DIRECTIVE_TEXT);
}

/** Where an offset of a text a reader holds stands in the stylesheet it came from. */
export type Place = (offset: number) => number;

/**
 * {@link stripDirectiveComments}, with the way back: the stripped text, and where
 * each of its offsets stands in the stylesheet, given that `text` starts at
 * `base` there. A reader takes its text from the one and its positions from the
 * other, so what it emits is the stripped reading and what it reports is where
 * the author wrote it.
 */
export function readDirectiveText(text: string, base: number): { text: string; place: Place } {
	const unmoved = { text, place: (offset: number) => base + offset };
	if (!text.includes("/")) return unmoved;
	// For each comment: the offset in the stripped text just past what it left,
	// and how far ahead of the stripped text `text` is from there on.
	const from: number[] = [];
	const ahead: number[] = [];
	let removed = 0;
	const stripped = replaceTrivia(text, DIRECTIVE_TEXT, {
		comment: (start, end) => {
			const residue = commentResidue(text, start);
			removed += end - start - residue.length;
			from.push(end - removed);
			ahead.push(removed);
			return residue;
		},
	});
	if (from.length === 0) return unmoved;
	const place: Place = (offset) => {
		let low = 0;
		let high = from.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (from[middle] <= offset) low = middle + 1;
			else high = middle;
		}
		return base + offset + (low === 0 ? 0 : ahead[low - 1]);
	};
	return { text: stripped, place };
}

/**
 * `text` with every comment turned into as many spaces, so a pattern reads it
 * the way a reader does, comments gone, while a match sits at the same offset
 * it has in `text`.
 */
export function blankComments(text: string, options: LexOptions): string {
	if (!text.includes("/")) return text;
	return replaceTrivia(text, options, { comment: blankSpan(text) });
}

/**
 * `text` with every comment and string turned into spaces, each offset where it
 * was — and with `keepLineBreaks` every line — so a pattern or a brace count
 * over it never lands inside either: the `@apply` in a comment, the `}` in
 * `content: "}"`. Comments and strings are found as the lexing mode `options`
 * finds them.
 */
export function blankCommentsAndStrings(
	text: string,
	options: LexOptions,
	blanking?: BlankOptions,
): string {
	const blankIt = blankSpan(text, blanking);
	return replaceTrivia(text, options, { comment: blankIt, string: blankIt });
}

/** Where the first character that is neither CSS whitespace nor comment is, or -1. */
export function firstCode(text: string): number {
	return walk(text, 0, (code) => !isCSSWhitespace(code), STYLESHEET);
}
