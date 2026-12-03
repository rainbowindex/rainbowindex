// ---------------------------------------------------------------------------
// JS cursor — the one lexer of JavaScript
// ---------------------------------------------------------------------------
// Leaf module of the scanner graph (it reads only `src/chars.ts`). What a
// stretch of JavaScript is made of is decided here, once, by {@link CodeCursor}:
// its token step owns where a literal, a comment and a regular expression end,
// whether a `/` opens a regular expression and a `<` a JSX element, and the
// stack of open brackets and template literals. Every other reader of
// JavaScript is a consumer of it: the walkers of js-scan.ts, a file's script
// regions (script-regions.ts), whose recovery rule is one of the cursor's
// options rather than a loop of its own, and the expression collectors
// (scanner/expression.ts), which follow its brackets token by token.

import {
	CC_BACKSLASH,
	CC_BACKTICK,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_DOT,
	CC_LESS_THAN,
	CC_NEWLINE,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	CC_QUOTE_DOUBLE,
	CC_QUOTE_SINGLE,
	CC_RETURN,
	CC_SLASH,
	CC_STAR,
	isJSIdentifierCode,
	isLineTerminatorCode,
	isUnicodeSpaceCode,
	skipWhileBack,
} from "../chars.js";

/** `'`, `"` or `` ` ``: a quote that opens a literal. */
export function isQuoteCode(code: number): boolean {
	return code === CC_QUOTE_SINGLE || code === CC_QUOTE_DOUBLE || code === CC_BACKTICK;
}

/** What a `"` or `'` literal's text runs to: its closing quote, an escape, or a line terminator. */
const DOUBLE_TURNS = /["\\\n\r\u2028\u2029]/g;
const SINGLE_TURNS = /['\\\n\r\u2028\u2029]/g;
/** The characters a template's text turns on: an escape, its closing backtick, an interpolation's `$`. */
const TEMPLATE_TURNS = /[\\`$]/g;
/** What ends a `//` comment: a line terminator (chars.ts' `isLineTerminatorCode`). */
const LINE_END_RE = /[\n\r\u2028\u2029]/g;

/**
 * Where the text of the `'` or `"` literal at `open` stops: at its closing quote,
 * at the line terminator that cuts it short, or at `to`. A stray quote, an
 * apostrophe in prose the walk was handed, takes no more than the rest of its
 * line. A backslash before the line break continues the literal, as it does in
 * the language.
 */
export function literalTextEnd(source: string, open: number, to = source.length): number {
	const turns = source.charCodeAt(open) === CC_QUOTE_DOUBLE ? DOUBLE_TURNS : SINGLE_TURNS;
	let i = open + 1;
	while (i < to) {
		turns.lastIndex = i;
		i = turns.exec(source)?.index ?? to;
		if (i >= to) return to;
		if (source.charCodeAt(i) !== CC_BACKSLASH) return i;
		// `\` + CRLF is one line continuation, not a continuation and a break.
		const crlf = source.charCodeAt(i + 1) === CC_RETURN && source.charCodeAt(i + 2) === CC_NEWLINE;
		i += crlf ? 3 : 2;
	}
	return to;
}

/**
 * Index just past the comment opening at `i`, bounded by `to`, or -1 when no
 * comment opens there. A line comment runs through the line terminator that
 * ends it — a CRLF as one — and a block comment through its closing delimiter;
 * either runs to `to` when it never closes.
 */
export function skipComment(source: string, i: number, to: number): number {
	if (source.charCodeAt(i) !== CC_SLASH) return -1;
	const next = source.charCodeAt(i + 1);
	if (next === CC_SLASH) {
		LINE_END_RE.lastIndex = i + 2;
		const lineEnd = LINE_END_RE.exec(source)?.index;
		if (lineEnd === undefined) return to;
		const crlf =
			source.charCodeAt(lineEnd) === CC_RETURN && source.charCodeAt(lineEnd + 1) === CC_NEWLINE;
		return Math.min(lineEnd + (crlf ? 2 : 1), to);
	}
	if (next === CC_STAR) {
		const close = source.indexOf("*/", i + 2);
		return close === -1 ? to : Math.min(close + 2, to);
	}
	return -1;
}

/**
 * The words after which an operand comes, so a `/` opens a regular expression
 * and a `<` may open a JSX element: `return /x/`, `typeof /x/`, `case <A />`.
 * Any other word ends an operand, as an identifier does: `a / b`.
 */
const OPERAND_KEYWORDS: ReadonlySet<string> = new Set([
	"await",
	"case",
	"delete",
	"do",
	"else",
	"in",
	"instanceof",
	"new",
	"of",
	"return",
	"throw",
	"typeof",
	"void",
	"yield",
]);

/**
 * Whether an operand is expected after the code character at `last` — the last
 * one before the token in question, or -1 at the start of the code — which is
 * what tells a regular expression from division and a JSX element from a
 * comparison. An identifier, a number or a closing bracket ends an operand
 * (`a / b`, `f(x) / 2`, `n < max`); punctuation and an operator do not, and
 * nor do the keywords that take an operand after them. Whether `last` closed a
 * literal is the walk's to know ({@link CodeCursor}).
 */
export function expectsOperand(source: string, last: number): boolean {
	if (last < 0) return true;
	const code = source.charCodeAt(last);
	if (code === CC_PAREN_CLOSE || code === CC_BRACKET_CLOSE || code === CC_BRACE_CLOSE) return false;
	if (!isJSIdentifierCode(code)) return true;
	const start = skipWhileBack(source, last, isJSIdentifierCode) + 1;
	// A property of that name is an operand: `x.return / 2`.
	if (source.charCodeAt(start - 1) === CC_DOT) return false;
	return OPERAND_KEYWORDS.has(source.slice(start, last + 1));
}

/**
 * Index of the `/` closing the regular expression literal that opens at
 * `start`, or -1 when the `/` opens none. A regular expression ends on its
 * line, at a `/` outside a character class and not escaped, so a `/` with no
 * such close on its line is division after all.
 */
function skipRegex(source: string, start: number, to: number): number {
	let inClass = false;
	for (let i = start + 1; i < to; i++) {
		const code = source.charCodeAt(i);
		if (isLineTerminatorCode(code)) return -1;
		if (code === CC_BACKSLASH) i++;
		else if (code === CC_BRACKET_OPEN) inClass = true;
		else if (code === CC_BRACKET_CLOSE) inClass = false;
		else if (code === CC_SLASH && !inClass) return i;
	}
	return -1;
}

/** What a {@link CodeCursor} can stand on. */
export type CodeTokenKind =
	/** A run of code, with no bracket that opens or closes in it. */
	| "code"
	/** A bracket, and the one that closes it. A closer no open bracket expects is code. */
	| "open"
	| "close"
	/** A `'` or `"` literal, its quotes included: to its last character when its line or the input ends first. */
	| "quoted"
	/** A template literal's backtick, a run of its text, and its closing backtick. */
	| "template-open"
	| "template-text"
	| "template-close"
	/**
	 * A template's `${`, and the `}` that closes it — or, for a walk that starts
	 * in an expression container ({@link CodeCursorOptions.expression}), the `}`
	 * that closes the container, at depth 0.
	 */
	| "interpolation-open"
	| "interpolation-close"
	| "comment"
	| "regex"
	/** A JSX element its {@link CodeCursorOptions.jsx} reader read, whole. */
	| "jsx";

/** What a {@link CodeCursor}'s stack holds: an open bracket and the closer it waits for, a template's text, or an interpolation. */
type Frame =
	| { readonly kind: "bracket"; readonly closer: number }
	| { readonly kind: "template" }
	| { readonly kind: "interpolation" };

const TEMPLATE: Frame = { kind: "template" };
const INTERPOLATION: Frame = { kind: "interpolation" };
const BRACKETS: ReadonlyMap<number, Frame> = new Map([
	[CC_PAREN_OPEN, { kind: "bracket", closer: CC_PAREN_CLOSE }],
	[CC_BRACKET_OPEN, { kind: "bracket", closer: CC_BRACKET_CLOSE }],
	[CC_BRACE_OPEN, { kind: "bracket", closer: CC_BRACE_CLOSE }],
]);

/** How a {@link CodeCursor} reads. */
export interface CodeCursorOptions {
	/**
	 * What a closer closes. "matched", the default: every bracket is one, and a
	 * closer the innermost open bracket does not expect closes nothing, so an
	 * expression's walk keeps its nesting exact. "braces-only": only `{` is a
	 * bracket, and a `}` closes the innermost brace or interpolation past any
	 * `(` or `[` that never closed — a file's regions recover so, and one
	 * half-typed call costs one expression rather than the rest of the file.
	 */
	readonly closers?: "matched" | "braces-only";
	/**
	 * Whether the walk starts inside an expression container, past its `{`:
	 * markup's `{…}`, JSX's, Vue's `{{ … }}`. The `}` that closes it is an
	 * "interpolation-close" at depth 0, past which the walk's caller reads on in
	 * the language around it.
	 */
	readonly expression?: boolean;
	/**
	 * Read the JSX element whose `<` is at `lt`, where a `<` stands and an
	 * operand is expected, and answer the index just past it — or -1 when it is
	 * not one, and the `<` is a comparison after all. Left out, a `<` is code.
	 */
	readonly jsx?: JSXReader;
}

/**
 * Where the JSX element whose `<` is at `lt` ends, just past it, or -1 when
 * none opens there: how a walk tells an element from a comparison.
 */
export type JSXReader = (lt: number) => number;

/**
 * JavaScript text, and the JSX elements in it: a file's text and the reader its
 * regions recorded the elements by (scanner/regions.ts), so a walk over a
 * stretch of it reads `<b>Don't</b>` as the element the file holds, and its
 * apostrophe as text. `jsx` is undefined where no element was read.
 */
export interface ScriptText {
	readonly source: string;
	readonly jsx: JSXReader | undefined;
}

/**
 * One token of `source[from, to)` at a time, read as JavaScript: `next()` moves
 * on and answers false at the end, and `kind`, `start` and `end` say what it
 * stands on. Literals, comments and regular expressions are one token each, so a
 * bracket inside any of them counts for nothing, and a closer that is not the one
 * the innermost open bracket expects closes nothing ({@link CodeCursorOptions}).
 *
 * Brackets and template literals share one explicit stack, so a template nested
 * in an interpolation in a template costs a stack entry, not a call, and no
 * nesting a file holds runs a walk out of stack.
 */
export class CodeCursor {
	kind: CodeTokenKind = "code";
	start = 0;
	end = 0;
	/** For "quoted" and "template-text": false for a literal its line or the input cut off. */
	terminated = true;
	/**
	 * The last character of code before this token — a bracket, an operator, a
	 * literal's closing quote — its whitespace and comments passed over, or -1
	 * when the walk read none before it: what a key, an operand or a call is told
	 * by.
	 */
	before = -1;
	readonly #source: string;
	readonly #to: number;
	readonly #frames: Frame[] = [];
	readonly #bracesOnly: boolean;
	readonly #jsx: JSXReader | undefined;
	#at: number;
	/** The last code character read, see {@link before}. */
	#last = -1;
	/** Whether `#last` ended an operand no character of its own shows: a literal, a regular expression, a JSX element. */
	#operandEnded = false;

	constructor(source: string, from = 0, to = source.length, options: CodeCursorOptions = {}) {
		this.#source = source;
		this.#at = from;
		this.#to = to;
		this.#bracesOnly = options.closers === "braces-only";
		this.#jsx = options.jsx;
		if (options.expression === true) this.#frames.push(INTERPOLATION);
	}

	/** How many brackets and template literals are open past this token. */
	get depth(): number {
		return this.#frames.length;
	}

	#token(kind: CodeTokenKind, start: number, end: number): true {
		this.kind = kind;
		this.start = start;
		this.end = end;
		this.#at = end;
		return true;
	}

	/** `at` is the last code character read: a bracket's, or one of a run's. */
	#code(at: number): void {
		this.#last = at;
		this.#operandEnded = false;
	}

	/** The token just read, ending at `end`, is an operand whose end no character of its own shows. */
	#operand(end: number): void {
		this.#last = end - 1;
		this.#operandEnded = true;
	}

	/** Whether an operand is expected where the walk stands: a `/` opens a regular expression, a `<` an element. */
	#expectsOperand(): boolean {
		return !this.#operandEnded && expectsOperand(this.#source, this.#last);
	}

	/** The frame a bracket opening with `code` pushes, or undefined when `code` opens none under this cursor's rule. */
	#opens(code: number): Frame | undefined {
		if (this.#bracesOnly && code !== CC_BRACE_OPEN) return undefined;
		return BRACKETS.get(code);
	}

	next(): boolean {
		const source = this.#source;
		const i = this.#at;
		if (i >= this.#to) return false;
		this.before = this.#last;
		const frames = this.#frames;
		const top = frames.length > 0 ? frames[frames.length - 1] : undefined;
		if (top === TEMPLATE) return this.#templateText(i);
		const code = source.charCodeAt(i);
		if (code === CC_BACKTICK) {
			frames.push(TEMPLATE);
			return this.#token("template-open", i, i + 1);
		}
		if (code === CC_QUOTE_SINGLE || code === CC_QUOTE_DOUBLE) {
			const text = literalTextEnd(source, i, this.#to);
			const closed = text < this.#to && source.charCodeAt(text) === code;
			const end = closed ? text + 1 : text;
			this.terminated = closed;
			this.#operand(end);
			return this.#token("quoted", i, end);
		}
		if (code === CC_SLASH) {
			const afterComment = skipComment(source, i, this.#to);
			if (afterComment !== -1) return this.#token("comment", i, afterComment);
			if (this.#expectsOperand()) {
				const close = skipRegex(source, i, this.#to);
				if (close !== -1) {
					this.#operand(close + 1);
					return this.#token("regex", i, close + 1);
				}
			}
		}
		if (code === CC_LESS_THAN && this.#jsx !== undefined && this.#expectsOperand()) {
			const end = this.#jsx(i);
			if (end !== -1) {
				this.#operand(end);
				return this.#token("jsx", i, end);
			}
		}
		const opened = this.#opens(code);
		if (opened !== undefined) {
			frames.push(opened);
			this.#code(i);
			return this.#token("open", i, i + 1);
		}
		const closes = top === undefined ? -1 : top.kind === "bracket" ? top.closer : CC_BRACE_CLOSE;
		if (code === closes) {
			frames.pop();
			this.#code(i);
			return this.#token(top === INTERPOLATION ? "interpolation-close" : "close", i, i + 1);
		}
		// A run of code, to the next character a token can start at.
		let at = i;
		for (;;) {
			if (!isUnicodeSpaceCode(source.charCodeAt(at))) this.#code(at);
			at++;
			if (at >= this.#to) break;
			const next = source.charCodeAt(at);
			if (next === closes || isQuoteCode(next) || next === CC_SLASH) break;
			if (this.#opens(next) !== undefined) break;
			if (next === CC_LESS_THAN && this.#jsx !== undefined) break;
		}
		return this.#token("code", i, at);
	}

	/** The token at `i`, in a template's text. */
	#templateText(i: number): boolean {
		const source = this.#source;
		const to = this.#to;
		let at = i;
		while (at < to) {
			TEMPLATE_TURNS.lastIndex = at;
			at = TEMPLATE_TURNS.exec(source)?.index ?? to;
			if (at >= to) break;
			const code = source.charCodeAt(at);
			if (code === CC_BACKSLASH) {
				at += 2;
			} else if (code === CC_BACKTICK || source.charCodeAt(at + 1) === CC_BRACE_OPEN) {
				if (at > i) {
					this.terminated = true;
					return this.#token("template-text", i, at);
				}
				if (code === CC_BACKTICK) {
					this.#frames.pop();
					this.#operand(at + 1);
					return this.#token("template-close", at, at + 1);
				}
				this.#frames.push(INTERPOLATION);
				// Its `{` is the code an interpolation's first operand follows.
				this.#code(at + 1);
				return this.#token("interpolation-open", at, at + 2);
			} else {
				at++;
			}
		}
		this.terminated = false;
		return this.#token("template-text", i, to);
	}
}
