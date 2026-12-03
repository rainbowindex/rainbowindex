/**
 * The lexical grammar of a class name: where an escape ends, where a quoted
 * span ends, which colons separate variants, where a `/modifier` begins, and
 * whether a text closes the delimiters it opens.
 *
 * Both readers of a class read it here — the compiler's parser
 * (utilities/parser.ts) and `ri()` (merge/) — because a class the two cut in
 * different places is a class `ri()` claims for a name the compiler never
 * compiled: `hover:content-['a]:b']` is a variant and a utility to both, never
 * one unknown name to one of them. Every reading below is one walk,
 * {@link walkClass}, so escapes, quotes and depth are read the same way by
 * each; the variant-group expander walks group text through it too
 * (directives/variant-groups.ts). The parts those cuts make — variants, `!`,
 * sign, an arbitrary property — are vocabulary/class-parts.ts.
 *
 * Browser-safe, importing nothing but the CSS leaves — the escape terminator,
 * the shared name class and the lexer's visitor type — the character codes and
 * the marker grammar, because `ri()` ships to the browser and this is the part
 * of the grammar it runs.
 */

import { escapeEnd } from "../css/escape.js";
import type { Visit } from "../css/lexer.js";
import { CSS_NAME_CHARS, CSS_NAME_CLASS } from "../css/names.js";
import { RELATIONAL_NAME_SRC } from "./markers.js";
import {
	CC_BACKSLASH,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_COLON,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	CC_QUOTE_DOUBLE,
	CC_QUOTE_SINGLE,
	CC_SLASH,
} from "../chars.js";

/**
 * Index of the quote closing the span opened at `i`, or -1 when it never
 * closes. Callers treat -1 as "this quote is an ordinary character", so a lone
 * apostrophe in `data-[x=it's]` stays harmless.
 */
function endOfQuoted(s: string, i: number): number {
	const quote = s.charCodeAt(i);
	for (let j = i + 1; j < s.length; j++) {
		const code = s.charCodeAt(j);
		// An escape is text however it is spelled, a quote included: skip to its last character.
		if (code === CC_BACKSLASH) j = escapeEnd(s, j) - 1;
		else if (code === quote) return j;
	}
	return -1;
}

/**
 * Which quoted spans {@link walkClass} skips whole.
 *
 * - `never`: none, so a quote is an ordinary character. For text that stands
 *   outside the brackets a string could be written in: a value's modifier, its
 *   words, an arbitrary property's colon.
 * - `always`: every closed one, so `content-['(']` opens nothing. For the inside
 *   of a bracket, and for selector text.
 * - `nested`: a closed one inside a bracket or a paren. For a whole class,
 *   where a quote at the top level is a stray character — markup cuts a token
 *   at a quote — and skipping to the next one would swallow the rest of it.
 */
export type QuotePolicy = "never" | "always" | "nested";

/**
 * Walk class text from `from`, handing `visit` each character that is syntax:
 * not one of an escape, which is text however it is spelled and ends where
 * css/escape.ts' `escapeEnd` says, and not one of a quoted span the
 * {@link QuotePolicy} skips. Returns where `visit` stopped it, or -1 at the end.
 *
 * `visit` is the CSS lexer's {@link Visit}, over class text. Which depth makes a
 * character nested is the visitor's to say, in one expression: a variant's
 * colon and a value's modifier stand outside `parens + brackets`, a group
 * closes where `braces` is 1.
 *
 * The walk of the class grammar. The parser, `ri()`, the scanner's cuts, the group
 * expander and selector text share its rules:
 *
 * - A delimiter that never closes holds the rest of the text: in `a[b c` the
 *   ` c` is inside the bracket, as in `a(b c` it is inside the paren, which is
 *   how CSS reads both.
 * - A stray closer is ignored, so it cannot hide the rest of the string: the
 *   colon after `[a)]` is at the top level, where the variant it ends is judged
 *   and refused.
 * - A quote that never closes is an ordinary character under every policy, and
 *   reaches `visit` like one.
 *
 * Group text is read by the same walk with its brackets skipped whole
 * ({@link walkGroupText}).
 */
export function walkClass(
	input: string,
	visit: Visit,
	quotes: QuotePolicy = "never",
	from = 0,
): number {
	return walkClassText(input, visit, quotes, from, input.length, false);
}

/**
 * {@link walkClass} over the group text `input[from, to)`. A bracket there is a
 * value, which opens and closes no group, so each one is skipped whole where
 * {@link endOfBracket} closes it — the quotes, parens and braces inside it with
 * it — and one that does not close before `to` holds the rest, as it does to the
 * class walk. A quote outside every bracket is an ordinary character: group text
 * is markup and code as much as classes. `visit` never sees an opening bracket,
 * so `brackets` is always 0.
 *
 * Every reader of a group — the matcher, the member split, the `@apply` paren
 * rewrite (directives/apply-groups.ts) — walks it here, so none of them can end
 * an escape, a bracket or a group where another does not.
 */
export function walkGroupText(input: string, from: number, to: number, visit: Visit): number {
	return walkClassText(input, visit, "never", from, to, true);
}

/** What a character is to {@link walkClassText}: text, or one of the few it reads. */
const TEXT = 0;
const ESCAPE = 1;
const QUOTE = 2;
const PAREN_OPEN = 3;
const PAREN_CLOSE = 4;
const BRACKET_OPEN = 5;
const BRACKET_CLOSE = 6;
const BRACE_OPEN = 7;
const BRACE_CLOSE = 8;

/** {@link walkClassText}'s reading of each ASCII code, so a character of text costs one look-up. */
const SYNTAX = ((): Uint8Array => {
	const table = new Uint8Array(128);
	table[CC_BACKSLASH] = ESCAPE;
	table[CC_QUOTE_SINGLE] = QUOTE;
	table[CC_QUOTE_DOUBLE] = QUOTE;
	table[CC_PAREN_OPEN] = PAREN_OPEN;
	table[CC_PAREN_CLOSE] = PAREN_CLOSE;
	table[CC_BRACKET_OPEN] = BRACKET_OPEN;
	table[CC_BRACKET_CLOSE] = BRACKET_CLOSE;
	table[CC_BRACE_OPEN] = BRACE_OPEN;
	table[CC_BRACE_CLOSE] = BRACE_CLOSE;
	return table;
})();

/**
 * The loop under {@link walkClass} and {@link walkGroupText}. Named apart from
 * the CSS lexer's `walk` (css/lexer.ts): the two read two languages, and a
 * reader of either should never find the other by its name.
 */
function walkClassText(
	input: string,
	visit: Visit,
	quotes: QuotePolicy,
	from: number,
	to: number,
	skipBrackets: boolean,
): number {
	let parens = 0;
	let brackets = 0;
	let braces = 0;
	let i = from;
	while (i < to) {
		const code = input.charCodeAt(i);
		const kind = code < 128 ? SYNTAX[code] : TEXT;
		if (kind === ESCAPE) {
			i = escapeEnd(input, i);
			continue;
		}
		if (kind === QUOTE && (quotes === "always" || (quotes === "nested" && parens + brackets > 0))) {
			const close = endOfQuoted(input, i);
			if (close !== -1) {
				i = close + 1;
				continue;
			}
		}
		if (kind === BRACKET_OPEN && skipBrackets) {
			const close = endOfBracket(input, i);
			i = close === -1 || close >= to ? to : close + 1;
			continue;
		}
		const next = visit(code, i, parens, brackets, braces);
		if (next === true) return i;
		if (typeof next === "number") {
			i = next;
			continue;
		}
		if (kind > QUOTE) {
			if (kind === PAREN_OPEN) parens++;
			else if (kind === PAREN_CLOSE) parens -= parens > 0 ? 1 : 0;
			else if (kind === BRACKET_OPEN) brackets++;
			else if (kind === BRACKET_CLOSE) brackets -= brackets > 0 ? 1 : 0;
			else if (kind === BRACE_OPEN) braces++;
			else braces -= braces > 0 ? 1 : 0;
		}
		i++;
	}
	return -1;
}

/** The `]` closing the bracket a walk starts on: the first one at bracket depth 1. */
const closesOpeningBracket: Visit = (code, _i, _parens, brackets) =>
	code === CC_BRACKET_CLOSE && brackets === 1;

/**
 * Index of the `]` closing the bracket opened at `start`, matched by bracket
 * depth alone, or -1 when it never closes. An escape and a closed quoted span
 * are skipped whole: `content-['\]']` closes after the quote, and
 * `has-[[data-x]]` after its second `]`. A paren is not counted, so
 * `p-[calc(1px]` closes, and the value reader refuses what it holds.
 *
 * The parser's arbitrary value, the variant split below and the group walk all
 * end a bracket here.
 */
export function endOfBracket(s: string, start: number): number {
	return walkClass(s, closesOpeningBracket, "always", start);
}

/**
 * Whether `text` closes every delimiter it opens, in order: each `(` and `[` by
 * its own closer, the innermost first, with no closer standing alone, and every
 * quote. Read by the class walk, so an escaped delimiter is text and a closed
 * quoted span is skipped: `'('` closes everything it opens, `'(` does not.
 *
 * What makes text safe to write into a declaration or a selector: CSS reads a
 * delimiter left open as holding the rest of the stylesheet. The two depths say
 * how deep a closer stands but not which delimiter opened last, so the order is
 * kept here: `([)]` closes as many as it opens, and still leaves its `(` open to
 * CSS, which reads the `)` as part of the bracket.
 */
export function closesEveryDelimiter(text: string): boolean {
	const open: number[] = [];
	const stop = walkClass(
		text,
		(code) => {
			if (code === CC_PAREN_OPEN || code === CC_BRACKET_OPEN) {
				open.push(code);
				return undefined;
			}
			if (code === CC_PAREN_CLOSE) return open.pop() !== CC_PAREN_OPEN;
			if (code === CC_BRACKET_CLOSE) return open.pop() !== CC_BRACKET_OPEN;
			// Every closed span was skipped before this one saw it.
			return code === CC_QUOTE_SINGLE || code === CC_QUOTE_DOUBLE;
		},
		"always",
	);
	return stop === -1 && open.length === 0;
}

/** A bracketed payload, `[…]`, with its brackets. */
export function isBracketed(text: string): boolean {
	return text.startsWith("[") && text.endsWith("]");
}

/**
 * Where `code` first stands outside every bracket and paren of class text, or
 * -1. Class text's top level: a brace nests nothing here, unlike CSS text's
 * (css/top-level.ts' `topLevelIndexOf`), and `code` is a character code.
 */
export function classTopLevelIndexOf(
	text: string,
	code: number,
	quotes: QuotePolicy = "never",
): number {
	return walkClass(
		text,
		(c, _i, parens, brackets) => c === code && parens + brackets === 0,
		quotes,
	);
}

/**
 * Class text cut at each character `isSeparator` accepts outside every bracket
 * and paren. Always one piece more than there are separators, empty ones kept.
 * Class text's split: a brace nests nothing here, unlike CSS text's
 * (css/top-level.ts' `splitTopLevel`, which takes a separator string).
 */
export function splitClassTopLevel(
	text: string,
	isSeparator: (code: number) => boolean,
	quotes: QuotePolicy = "never",
): string[] {
	const pieces: string[] = [];
	let start = 0;
	walkClass(
		text,
		(code, i, parens, brackets) => {
			if (parens + brackets === 0 && isSeparator(code)) {
				pieces.push(text.slice(start, i));
				start = i + 1;
			}
			return undefined;
		},
		quotes,
	);
	pieces.push(text.slice(start));
	return pieces;
}

/**
 * Where a class value's `/modifier` begins — the first `/` outside brackets and
 * parens — or -1. `[3px]/7` → 5, `[var(--x)]/[50%]` → 10, `red-500/50` → 7,
 * `[url(a/b)]` → -1.
 *
 * One rule for every family and both layers, so a value with two `/` has the
 * same base in a colour, in `text-*` and in `ri()`.
 */
export function modifierIndex(value: string): number {
	// Cheap gate: most values carry no modifier, and every caller asks.
	if (value.indexOf("/") === -1) return -1;
	return classTopLevelIndexOf(value, CC_SLASH);
}

/** A class value without its `/modifier`: `red-500/50` is `red-500`. */
export function beforeModifier(value: string): string {
	const slash = modifierIndex(value);
	return slash === -1 ? value : value.slice(0, slash);
}

/**
 * A class value split at its modifier: `red-500/50` is the colour `red-500` with
 * the modifier `50`. `modifier` is null when there is none, and also when
 * either side would be empty — `/50` and `red-500/` name no utility and no
 * modifier.
 */
export function splitModifier(input: string): { base: string; modifier: string | null } {
	const slash = modifierIndex(input);
	if (slash <= 0 || slash === input.length - 1) return { base: input, modifier: null };
	return { base: input.slice(0, slash), modifier: input.slice(slash + 1) };
}

/**
 * A CSS custom-property name — `--` and a run of name characters — as the body
 * of a regex: one grammar for the `(--x)` shorthand wherever a class may write
 * it, and for the arbitrary-property validator. Compile with the `u` flag.
 *
 * The name characters are {@link CSS_NAME_CLASS}, the set the token-reference
 * reader splices too (theme/token-refs.ts `varReference`), so `p-(--café)` reads
 * a variable whose `var(--café)` keeps its token in `:root`. It stays here
 * rather than beside that reader because the vocabulary reads only the leaves.
 */
export const CSS_VAR_NAME_SRC = `--${CSS_NAME_CLASS}+`;
const CSS_VAR_NAME_RE = new RegExp(`^${CSS_VAR_NAME_SRC}$`, "u");

/**
 * `(--x)` read as `var(--x)`, or null when the token is not the shorthand. The
 * one reader of it outside a value's own brackets: an alpha modifier, a line
 * height and a fluid endpoint each read it here.
 */
export function varShorthand(token: string): string | null {
	if (!token.startsWith("(") || !token.endsWith(")")) return null;
	const name = token.slice(1, -1);
	return CSS_VAR_NAME_RE.test(name) ? `var(${name})` : null;
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

/**
 * The name before a variant's bracket: `data`, `group-hover`, `nth-last`.
 *
 * Its characters are {@link CSS_NAME_CLASS}, the one name set, because two
 * directives name a variant rather than a class family: an `@breakpoint` key and
 * an `@custom` name. Every name those directives accept — `café`, and the `a_b`
 * RI-1017 allows — is then a variant a class can reach. A leading `-` is out,
 * so a negative utility is never read as a variant name.
 */
const VARIANT_NAME_RE = new RegExp(`^[\\w${CSS_NAME_CHARS}]${CSS_NAME_CLASS}*$`, "u");

/** The `/name` suffix of a named group (`group-hover/item`, `group-[[x]]/item`): the anchor a marker names. */
const VARIANT_MODIFIER_RE = new RegExp(`^/${RELATIONAL_NAME_SRC}$`, "u");

/**
 * Whether `s` is spelled as a variant can be: arbitrary (one bracket, closed at
 * its end), `@`-prefixed, `*`/`**`, or a name with an optional bracket and an
 * optional named-group suffix.
 *
 * The class grammar cuts a variant at its colon however it is spelled
 * ({@link findVariantColon}); this is what the variant resolver holds the
 * variant to before it reads it (cascade/variants.ts). So `group-*`,
 * `group-hover/` and a bracket that never closes resolve to nothing, and the
 * class is reported for its unknown variant (RI-1004) instead of vanishing as
 * one unknown utility.
 */
export function isVariantSpelling(s: string): boolean {
	if (!s) return false;
	if (s.charCodeAt(0) === CC_BRACKET_OPEN) return endOfBracket(s, 0) === s.length - 1;
	if (s.startsWith("@")) return true;
	if (s === "*" || s === "**") return true;
	let name = s;
	let tail = "";
	const bracketStart = s.indexOf("[");
	if (bracketStart !== -1) {
		const bracketEnd = endOfBracket(s, bracketStart);
		if (bracketEnd === -1) return false;
		name = s.slice(0, bracketStart);
		tail = s.slice(bracketEnd + 1);
	} else {
		// No bracket: the only tail a variant may carry is a named group's
		// `/item`, which the name pattern alone would reject.
		const slash = s.indexOf("/");
		if (slash !== -1) {
			name = s.slice(0, slash);
			tail = s.slice(slash);
		}
	}
	return VARIANT_NAME_RE.test(name) && (tail === "" || VARIANT_MODIFIER_RE.test(tail));
}

/**
 * Index of the colon ending the variant that starts at `from`, or -1 when
 * `input` has no variant there. A colon inside brackets, parens, an escape or a
 * closed quote is part of the variant or the value, so `data-[state=open]:` is
 * one variant and `content-['a:b']` one utility. Quotes count only inside a
 * bracket ({@link QuotePolicy} `nested`): there a `]` is the variant's content
 * (`data-[x="]"]` is one bracket), and outside one a stray quote in a scanned
 * token must not swallow the rest of the class.
 *
 * Any other colon ends a variant, however what stands before it is spelled, as
 * long as something does: `group-*:p-1` is the variant `group-*` on `p-1`,
 * which the resolver refuses ({@link isVariantSpelling}), so a malformed
 * variant is reported as one rather than read into a utility nothing has. For
 * the same reason a bracket that never closes ({@link endOfBracket}) holds no
 * colon here, although the walk reads it as holding the rest of the class:
 * the split reads the class again from past its opener, so `has-[[data-x]:flex`
 * is the variant `has-[[data-x]`, its opener an ordinary character.
 */
export function findVariantColon(input: string, from = 0): number {
	for (let start = from; ; ) {
		// The last `[` that opened at the top level.
		let opener = -1;
		const colon = walkClass(
			input,
			(code, i, parens, brackets) => {
				if (code === CC_COLON) return parens + brackets === 0;
				if (code === CC_BRACKET_OPEN && parens + brackets === 0) opener = i;
				return undefined;
			},
			"nested",
			start,
		);
		if (colon !== -1) return colon > from ? colon : -1;
		if (opener === -1 || endOfBracket(input, opener) !== -1) return -1;
		start = opener + 1;
	}
}

/**
 * Each variant of a class, outermost first, as the span `[start, colon)` —
 * `sm:hover:p-4` visits `[0, 2)` and `[3, 8)` — and the index of the colon
 * ending the last one, or -1 for a class with none. The variants are the ones
 * the parser reads, so `ri()` claims for the utility the compiler compiles.
 * Index-based, so a class with no colon at all, the common case, allocates
 * nothing.
 */
export function forEachVariant(
	cls: string,
	visit?: (start: number, colon: number) => void,
): number {
	if (cls.indexOf(":") === -1) return -1;
	let end = -1;
	for (;;) {
		const colon = findVariantColon(cls, end + 1);
		if (colon === -1) return end;
		visit?.(end + 1, colon);
		end = colon;
	}
}
