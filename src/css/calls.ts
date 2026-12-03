/**
 * A value's calls, `name(…)`, over the walk (css/lexer.ts).
 *
 * A call is a name with its `(` straight after it, through the `)` that closes
 * it. The compile-time functions (`--theme()`, `--alpha()`, `--spacing()` in
 * theme/functions.ts), the Tailwind migrator and the directives that name a
 * function — `light-dark()`, `selector()`, `superellipse()`, a `var()` family —
 * read theirs here. `url()` is the exception: CSS reads an unquoted one as a token
 * of its own, so css/imports.ts reads its argument, over the same reading of its
 * name.
 */

import { CC_PAREN_OPEN, trimCSSWhitespace } from "../chars.js";
import { keyword, MATH_FUNCTIONS } from "./keywords.js";
import { closingParen, type LexOptions, stopsAt, VALUE_TEXT, walk } from "./lexer.js";
import { isNameCode, nameEnd } from "./names.js";
import { splitTopLevel } from "./top-level.js";

/** A call, `name(…)`, read where its name starts. */
export interface Call {
	/**
	 * Its name as CSS compares one: ASCII case-insensitively, so in lower case —
	 * `OKLCH(…)` is `oklch` — but for a dashed name (`--theme`), which is
	 * case-sensitive and stays as written.
	 */
	readonly name: string;
	/** Where its name starts. */
	readonly start: number;
	/** Where its argument starts: just past the `(`. */
	readonly argStart: number;
	/** The offset of the `)` that closes it. */
	readonly close: number;
	/** Just past that `)`. */
	readonly end: number;
	/** Its argument, trimmed of CSS whitespace. */
	readonly inner: string;
}

/** {@link Call.name}'s rule: a dashed name as written, any other as a {@link keyword}. */
const callName = (written: string): string =>
	written.startsWith("--") ? written : keyword(written);

/**
 * The call whose name starts at `at`, or null when none does or it never
 * closes.
 *
 * The name is a CSS identifier with its `(` straight after it: CSS reads
 * `rgb (…)` as a word and a parenthesized group, not as a call. The `)` that
 * closes the call is the first one outside every string, comment, escape and
 * group of parentheses its argument opens, read by the walk that reads the
 * rest of the stylesheet, which counts each kind of bracket apart — so a `)`
 * closes the call whatever `[` or `{` it stands in. Inside a call no `//` opens
 * a comment, however the text around it is read, so a call is the same in a
 * stylesheet, a directive and a value.
 */
export function callAt(text: string, at: number): Call | null {
	const open = nameEnd(text, at);
	if (open === -1 || text.charCodeAt(open) !== CC_PAREN_OPEN) return null;
	const close = closingParen(text, open, VALUE_TEXT);
	if (close === -1) return null;
	return {
		name: callName(text.slice(at, open)),
		start: at,
		argStart: open + 1,
		close,
		end: close + 1,
		inner: trimCSSWhitespace(text.slice(open + 1, close)),
	};
}

/**
 * `text` as one call, whole — its name at the first character, its `)` the
 * last; null when it is not exactly one call. The reading of a value that is a
 * function or nothing: `light-dark(…)`, `selector(…)`, `superellipse(…)`, a
 * `var()` family.
 */
export function wholeCall(text: string): Call | null {
	const call = callAt(text, 0);
	return call === null || call.end !== text.length ? null : call;
}

/**
 * What a call search looks for: one function's name, `--theme`, or several,
 * found in source order. Each is spelled as {@link Call.name} compares one — a
 * dashed name as it is written, any other in lower case — so `var` finds
 * `VAR(` too.
 */
export type CallNames = string | readonly string[];

/**
 * Whether `value` has a call of `name` opening at `at`, in any spelling CSS reads
 * as that name — compared as {@link Call.name} compares one: `VAR(--x)` opens
 * with a call of `var`, and `var (--x)` does not.
 */
export function isCallTo(value: string, name: string, at = 0): boolean {
	if (value.charCodeAt(at + name.length) !== CC_PAREN_OPEN) return false;
	if (name.startsWith("--")) return value.startsWith(name, at);
	return keyword(value.slice(at, at + name.length)) === name;
}

/** The walk's stop table for a search of `names`: each name's first letter, in both cases. */
const searchStops = (names: readonly string[]): Uint8Array =>
	stopsAt(names.map((name) => name[0] + name[0].toUpperCase()).join(""));

/**
 * Where each call of `names` starts, in source order: the name read as code —
 * outside every string, comment and escape — at the start of a name, so
 * `content: "--spacing(4)"`, `/* --theme(--x) *\/` and `--my-var(…)` hold no
 * call of `--spacing`, `--theme` or `var`. A name nested in another call's
 * argument is listed too; the readers below decide whether to look inside an
 * argument.
 */
function callStarts(
	value: string,
	names: readonly string[],
	stops: Uint8Array,
	lex: LexOptions,
): number[] {
	const starts: number[] = [];
	walk(
		value,
		0,
		(_code, i) => {
			if (i > 0 && isNameCode(value.charCodeAt(i - 1))) return;
			if (names.some((name) => isCallTo(value, name, i))) starts.push(i);
		},
		{ ...lex, stops },
	);
	return starts;
}

/**
 * Hand each call of `names` to `visit`, left to right, and carry on past it, or
 * into its argument when `visit` says to descend. An unclosed call ends the
 * search: it and everything after it is left as text.
 */
function eachCall(
	value: string,
	names: CallNames,
	lex: LexOptions,
	visit: (call: Call) => "descend" | "past",
): void {
	if (!value.includes("(")) return;
	const list = typeof names === "string" ? [names] : names;
	let from = 0;
	for (const start of callStarts(value, list, searchStops(list), lex)) {
		if (start < from) continue;
		const call = callAt(value, start);
		if (call === null) return;
		from = visit(call) === "descend" ? call.argStart : call.end;
	}
}

/**
 * Every call of `names`, left to right. A call nested inside another's argument
 * is part of that argument, not a call of its own. An unclosed call ends the
 * search.
 *
 * `lex` is how the value is read, {@link VALUE_TEXT} unless the caller holds
 * text where `//` opens a comment.
 */
export function balancedCalls(
	value: string,
	names: CallNames,
	lex: LexOptions = VALUE_TEXT,
): Call[] {
	const calls: Call[] = [];
	eachCall(value, names, lex, (call) => {
		calls.push(call);
		return "past";
	});
	return calls;
}

/**
 * `value` with each call of `names` replaced by what `rewrite` makes of it.
 *
 * A string replaces the call whole, and the search goes on after its `)`, so a
 * call nested in the argument is the rewrite's to handle. `null` leaves the
 * call as written and looks for more inside its argument — how a `var()` that
 * is not the one sought is walked into, so one nested in its fallback is still
 * found. An unclosed call ends the search as {@link balancedCalls} does.
 */
export function rewriteCalls(
	value: string,
	names: CallNames,
	rewrite: (call: Call) => string | null,
	lex: LexOptions = VALUE_TEXT,
): string {
	let out = "";
	let copied = 0;
	eachCall(value, names, lex, (call) => {
		const replacement = rewrite(call);
		if (replacement === null) return "descend";
		out += value.slice(copied, call.start) + replacement;
		copied = call.end;
		return "past";
	});
	return out + value.slice(copied);
}

/**
 * A `var()` argument read into the custom property it names and the fallback
 * after the first top-level comma, null when it has none.
 */
export function varArgument(inner: string): { name: string; fallback: string | null } {
	const [name, ...fallback] = splitTopLevel(inner, ",", VALUE_TEXT);
	return {
		name: trimCSSWhitespace(name),
		fallback: fallback.length === 0 ? null : trimCSSWhitespace(fallback.join(",")),
	};
}

const MATH_FUNCTION_STOPS = searchStops(MATH_FUNCTIONS);

/**
 * Whether a value calls a math function, which computes a number of whatever
 * type the property needs: read as {@link callAt} reads a name, so `CALC(1px)`
 * does, and `my-min(1)` and `"calc(1)"` do not. The `(` gate first: most values
 * have none, and every caller asks per value.
 */
export function hasMathFunction(value: string): boolean {
	return (
		value.includes("(") &&
		callStarts(value, MATH_FUNCTIONS, MATH_FUNCTION_STOPS, VALUE_TEXT).length > 0
	);
}
