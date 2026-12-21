/**
 * CSS text as the compiler reads a stylesheet — where its comments and strings
 * are, the text with them blanked, and where a block closes — for a host that
 * reads a stylesheet's structure itself: rules, selectors, a directive's body.
 *
 * Each is the lexer's own reading (css/lexer.ts), under the stylesheet rule: a
 * string ends at its line, `//` is a comment only where a statement could
 * start, and a backslash escapes what follows it. A reader that reads its text
 * under another of the lexer's presets blanks it with css/comments.ts'
 * `blankCommentsAndStrings`, naming the preset.
 */

import { CC_STAR, isCSSLineBreak } from "../chars.js";
import { blankCommentsAndStrings } from "../css/comments.js";
import { closingBrace as closingBraceIn, eachTrivia, STYLESHEET } from "../css/lexer.js";
import type { BlankOptions } from "../text.js";

/** A comment or a string in a stylesheet, delimiters included. */
export interface CssTrivia {
	readonly kind: "comment" | "string";
	/** [start, end) of it in the text: a line comment ends before its line break. */
	readonly start: number;
	readonly end: number;
	/**
	 * Whether its own delimiter ends it: a block comment's `*\/`, a line
	 * comment's line break, a string's closing quote. False for one the text
	 * ends inside, and for a string that runs off its line — CSS ends it there.
	 */
	readonly closed: boolean;
}

/** Every comment and string in `css`, in order, as the compiler reads a stylesheet. */
export function cssTrivia(css: string): CssTrivia[] {
	const found: CssTrivia[] = [];
	eachTrivia(css, STYLESHEET, {
		comment: (start, end) => {
			const block = css.charCodeAt(start + 1) === CC_STAR;
			const closed = block
				? end - start >= 4 && css.endsWith("*/", end)
				: isCSSLineBreak(css.charCodeAt(end));
			found.push({ kind: "comment", start, end, closed });
		},
		string: (start, end, closed) => found.push({ kind: "string", start, end, closed }),
	});
	return found;
}

/**
 * How {@link blankTrivia} blanks: `keepLineBreaks` keeps each line break inside
 * a comment or a string — a CR, an LF, a CRLF, a line or paragraph separator —
 * so a line of the blanked text is the line it was. Left out, every character
 * becomes a space, as the compiler collapses a comment to a space before it
 * reads a directive body line by line. The canonical blank's own options
 * (text.ts).
 */
export type BlankTriviaOptions = BlankOptions;

/**
 * `css` with every comment and string turned into spaces, each offset where it
 * was, so a pattern or a brace count over it never lands inside either: the
 * `@apply` in a comment, the `}` in `content: "}"`.
 */
export function blankTrivia(css: string, options: BlankTriviaOptions = {}): string {
	return blankCommentsAndStrings(css, STYLESHEET, options);
}

/**
 * The `}` that closes the `{` at `open`, or -1 when none does: braces in
 * comments and strings, and escaped ones, close nothing.
 */
export function closingBrace(css: string, open: number): number {
	return closingBraceIn(css, open, STYLESHEET);
}
