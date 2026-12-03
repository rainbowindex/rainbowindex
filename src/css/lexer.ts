/**
 * The walk over CSS as written: where a comment, a string, an escape or a block
 * ends, with offsets into the text that came in. css/at-rules.ts, css/comments.ts,
 * css/top-level.ts and css/calls.ts read their questions through it, and so do the
 * directive parser and the stylesheet stripper. It imports only the character
 * codes and the whitespace rule (`src/chars.ts`), a leaf that imports nothing, so
 * every layer can lean on it, the browser-bound editor entry included.
 *
 * It reads CSS the way CSS tokenizes it: an `@`, `{` or `;` inside a comment or
 * a string is text, a string ends at its line, and a backslash escapes the
 * character after it — `.a\{` opens no block, `.a\;` ends no statement, and
 * `"a\"b"` is one string.
 *
 * `//` is the one thing CSS does not have and people write anyway, so where it
 * opens a comment is a choice each caller states ({@link LineComments}) rather
 * than an accident of which walker it happened to run.
 */

import {
	CC_BACKSLASH,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_NEWLINE,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	isQuoteCode,
	CC_RETURN,
	CC_SEMICOLON,
	CC_SLASH,
	CC_SPACE,
	CC_STAR,
	isCSSLineBreak,
	skipWhile,
} from "../chars.js";

/**
 * Where `//` opens a comment, which runs to the end of its line.
 *
 * - `never` — nowhere: standard CSS, which has no line comments. A package's
 *   stylesheet is read this way, and so is a value.
 * - `statement` — where a statement could start: at the start of the text, or
 *   after `;`, `{` or `}`, and outside parentheses. That is where the ones
 *   people write sit, while `url(//cdn…)` and `--origin: https://…` are
 *   content. It is how the compiler reads a stylesheet, and RI-1011 reports
 *   each one it meets.
 * - `anywhere` — wherever it stands outside a string or parentheses. It is how
 *   a directive's own text is read, prelude and body alike: `brand: 0.18 330
 *   // primary` is a value and a note, and a `}` inside the note does not
 *   close the body.
 */
export type LineComments = "never" | "statement" | "anywhere";

/** The brand of a lexing mode: only the presets below carry it. */
declare const PRESET: unique symbol;

export interface LexOptions {
	/**
	 * Where `//` opens a comment. Required: what a walk reads is a stylesheet, a
	 * directive's text or a value, and the caller says which, by one of the
	 * presets below.
	 */
	readonly lineComments: LineComments;
	/**
	 * Held by the three presets alone, so `{ lineComments: "never" }` written out
	 * is no `LexOptions`: a walk reads by a preset, or by one spread with options
	 * of its own (`{ ...VALUE_TEXT, stops }`).
	 */
	readonly [PRESET]: true;
}

/** A lexing mode as one of the presets below: the one place a `LexOptions` is made. */
function preset(lineComments: LineComments): LexOptions {
	return Object.freeze({ lineComments }) as LexOptions;
}

/** How the compiler reads a stylesheet: `//` is a comment where a statement could start. */
export const STYLESHEET: LexOptions = preset("statement");

/** How it reads a directive's own text, prelude and body: `//` is a comment anywhere. */
export const DIRECTIVE_TEXT: LexOptions = preset("anywhere");

/**
 * How it reads standard CSS — a value, a declaration, a rule body, a package's
 * stylesheet: `//` is no comment, so `url(//cdn…)` is text.
 */
export const VALUE_TEXT: LexOptions = preset("never");

export interface WalkOptions extends LexOptions {
	/** Each comment, `[start, end)`. A line comment ends before its newline. */
	readonly comment?: (start: number, end: number) => void;
	/** Each string, `[start, end)`, quotes included; `closed` is false for one that runs off its line or the text. */
	readonly string?: (start: number, end: number, closed: boolean) => void;
	/**
	 * Whether `from` is where a statement could start. True when left out, as
	 * at the start of a text; a caller resuming mid-statement says so.
	 */
	readonly statementStart?: boolean;
	/**
	 * The characters `visit` is called for, from {@link stopsAt}; every other
	 * one is only walked over. Left out, it is called for every character. A
	 * walk over a whole stylesheet that only wants its `@`s should not pay a
	 * call for each of the others.
	 */
	readonly stops?: Uint8Array;
}

/** The tables {@link stopsAt} has built: its keys are the character sets written in the source. */
const STOP_TABLES = new Map<string, Uint8Array>();

/** A {@link WalkOptions.stops} table: the ASCII characters in `chars`. */
export function stopsAt(chars: string): Uint8Array {
	let table = STOP_TABLES.get(chars);
	if (table === undefined) {
		table = new Uint8Array(128);
		for (let i = 0; i < chars.length; i++) table[chars.charCodeAt(i)] = 1;
		STOP_TABLES.set(chars, table);
	}
	return table;
}

/** For a walk that only wants the comments or the strings it passes. */
const NOTHING = stopsAt("");

/**
 * What a walk does with one character: `true` stops the walk there, a number
 * resumes it at that index — past a span the caller has read itself — and
 * anything else moves on. A visitor that only ever moves on returns nothing;
 * one that only finds a stop is {@link firstStop}'s `accept`.
 *
 * `parens`, `brackets` and `braces` are the depths of `( )`, `[ ]` and `{ }`
 * the character stands in, before the character itself counts. Each is counted
 * apart and none goes below zero, so a stray closer is ignored and a `]` does
 * not close a `(`, as CSS reads them. Which of the three makes a character
 * nested is the caller's to say, in one expression: a value splitter asks all
 * three, a declaration reader only the first two.
 */
export type Visit = (
	code: number,
	i: number,
	parens: number,
	brackets: number,
	braces: number,
) => boolean | number | undefined;

/**
 * Where the string opening at `start` ends: past its closing quote, or at the
 * line break an unclosed one stops at, as CSS reads it. A backslash carries it
 * over the character after it, and a CRLF is one line break. The string goes to
 * `onString` with whether it closed, which only this reader knows.
 */
function stringEnd(css: string, start: number, onString: WalkOptions["string"]): number {
	const quote = css.charCodeAt(start);
	let j = start + 1;
	while (j < css.length) {
		const code = css.charCodeAt(j);
		if (code === quote) {
			onString?.(start, j + 1, true);
			return j + 1;
		}
		if (isCSSLineBreak(code)) {
			onString?.(start, j, false);
			return j;
		}
		if (code !== CC_BACKSLASH) j += 1;
		else j += css.charCodeAt(j + 1) === CC_RETURN && css.charCodeAt(j + 2) === CC_NEWLINE ? 3 : 2;
	}
	onString?.(start, css.length, false);
	return css.length;
}

/**
 * The string opening at `start`, for a reader that stands on a quote and wants
 * that one string: where it ends, and whether its closing quote is what ended
 * it. It reads escapes and line ends as the walk does.
 */
export function readString(css: string, start: number): { end: number; closed: boolean } {
	let closed = false;
	const end = stringEnd(css, start, (_start, _end, wasClosed) => {
		closed = wasClosed;
	});
	return { end, closed };
}

const endsStatement = (code: number): boolean =>
	code === CC_SEMICOLON || code === CC_BRACE_OPEN || code === CC_BRACE_CLOSE;

const isLineCommentCode = (code: number): boolean => !isCSSLineBreak(code);

/**
 * Walk `css` from `from`. Each character outside comments and strings goes to
 * `visit` — an escape's backslash does, the character it escapes does not —
 * and the walk stops at the first one `visit` returns true for. Comments and
 * strings go to the options' `comment` and `string`. Returns where it stopped,
 * or -1 at the end.
 */
export function walk(css: string, from: number, visit: Visit, options: WalkOptions): number {
	const { lineComments } = options;
	const stops = options.stops;
	let statementStart = options.statementStart ?? true;
	let parens = 0;
	let brackets = 0;
	let braces = 0;
	let i = from;
	while (i < css.length) {
		const code = css.charCodeAt(i);
		if (code === CC_SLASH) {
			const next = css.charCodeAt(i + 1);
			if (next === CC_STAR) {
				const close = css.indexOf("*/", i + 2);
				const end = close === -1 ? css.length : close + 2;
				options.comment?.(i, end);
				i = end;
				continue;
			}
			if (
				next === CC_SLASH &&
				parens === 0 &&
				(lineComments === "anywhere" || (lineComments === "statement" && statementStart))
			) {
				const end = skipWhile(css, i + 2, isLineCommentCode);
				options.comment?.(i, end);
				i = end;
				continue;
			}
		} else if (isQuoteCode(code)) {
			i = stringEnd(css, i, options.string);
			statementStart = false;
			continue;
		}
		if (stops === undefined || (code < 128 && stops[code] === 1)) {
			const result = visit(code, i, parens, brackets, braces);
			if (result === true) return i;
			if (typeof result === "number") {
				// Resumed past a span the visitor read itself: a statement may start
				// again exactly where that span ended in `;`, `{` or `}`.
				i = result;
				statementStart = i === 0 || endsStatement(css.charCodeAt(i - 1));
				continue;
			}
		}
		if (code === CC_BACKSLASH) {
			statementStart = false;
			i += 2;
			continue;
		}
		if (code === CC_PAREN_OPEN) parens++;
		else if (code === CC_PAREN_CLOSE) parens -= parens > 0 ? 1 : 0;
		else if (code === CC_BRACKET_OPEN) brackets++;
		else if (code === CC_BRACKET_CLOSE) brackets -= brackets > 0 ? 1 : 0;
		else if (code === CC_BRACE_OPEN) braces++;
		else if (code === CC_BRACE_CLOSE) braces -= braces > 0 ? 1 : 0;
		if (code > CC_SPACE) statementStart = endsStatement(code);
		i++;
	}
	return -1;
}

const stopHere = (): boolean => true;

/**
 * The first character of `chars` at or after `from` outside comments, strings
 * and escapes, or -1. `accept`, when given, is asked the depths of `( )`, `[ ]`
 * and `{ }` the character stands in ({@link Visit}), and a character it refuses
 * is walked over. The depths count from `from`, so a walk that starts on an
 * opener finds its closer at depth 1.
 */
export function firstStop(
	text: string,
	from: number,
	chars: string,
	options: Omit<WalkOptions, "stops">,
	accept?: (parens: number, brackets: number, braces: number) => boolean,
): number {
	const visit: Visit =
		accept === undefined
			? stopHere
			: (_code, _i, parens, brackets, braces) => accept(parens, brackets, braces);
	return walk(text, from, visit, { ...options, stops: stopsAt(chars) });
}

/** Hand `on` each comment and string in `text`, and walk over everything else. */
export function eachTrivia(
	text: string,
	lex: LexOptions,
	on: Pick<WalkOptions, "comment" | "string">,
): void {
	// `lex` may be a wider object (a `TriviaRewrite` carries replacers of its
	// own), so only its mode is taken from it.
	walk(text, 0, () => undefined, {
		...lex,
		statementStart: true,
		comment: on.comment,
		string: on.string,
		stops: NOTHING,
	});
}

/**
 * Where the prelude starting at `from` ends: the first `{`, `;` or `}` outside
 * comments, strings and parentheses, or -1 when the text ends first.
 *
 * A `}` ends it too, because that is where CSS ends an at-rule written inside
 * a block that closes before the at-rule does; the caller reads which of the
 * three it was.
 */
export function preludeEnd(css: string, from: number, options: LexOptions): number {
	return firstStop(
		css,
		from,
		"{;}",
		{ ...options, statementStart: false },
		(parens) => parens === 0,
	);
}

/** The `}` that closes the `{` at `open`, or -1. */
export function closingBrace(css: string, open: number, options: LexOptions): number {
	return firstStop(css, open, "}", options, (_parens, _brackets, braces) => braces === 1);
}

/** The `)` that closes the `(` at `open`, or -1. */
export function closingParen(css: string, open: number, options: LexOptions): number {
	return firstStop(css, open, ")", options, (parens) => parens === 1);
}
