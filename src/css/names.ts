/**
 * What a CSS name is made of, in two halves that serve different readers.
 *
 * The code half ({@link isNameCode}, {@link isNameStartCode}, {@link nameEnd})
 * is how CSS tokenizes a name, for a reader of CSS structure: an at-rule's name
 * and a call's. The pattern half ({@link CSS_NAME_CLASS} and what builds on it)
 * is that grammar narrowed past ASCII to letters, marks and digits, for a reader
 * that pulls names out of running text, the markup scanner's included.
 *
 * Imports only the character codes, so every layer can read it.
 */

import {
	CC_ASCII_MAX,
	CC_BACKSLASH,
	CC_HYPHEN,
	CC_UNDERSCORE,
	isDigitCode,
	isLetterCode,
} from "../chars.js";
import { escapeEnd } from "./escape.js";

/** Whether a character continues a name: an ASCII letter, digit, `_` or `-`, or anything past ASCII. */
export function isNameCode(code: number): boolean {
	return (
		isLetterCode(code) ||
		isDigitCode(code) ||
		code === CC_HYPHEN ||
		code === CC_UNDERSCORE ||
		code > CC_ASCII_MAX
	);
}

/** Whether a character can open a name, after an optional `-`: a name character other than a digit or `-`, or an escape's backslash. */
function isNameStartCode(code: number): boolean {
	return code === CC_BACKSLASH || (isNameCode(code) && code !== CC_HYPHEN && !isDigitCode(code));
}

/**
 * Where the name starting at `at` ends, or -1 when no CSS identifier starts
 * there: a name start, a `-` and one, or `--`, then name characters and
 * escapes.
 */
export function nameEnd(text: string, at: number): number {
	const first = text.charCodeAt(at);
	const second = text.charCodeAt(at + 1);
	if (
		!(first === CC_HYPHEN
			? second === CC_HYPHEN || isNameStartCode(second)
			: isNameStartCode(first))
	) {
		return -1;
	}
	let i = at;
	while (i < text.length) {
		const code = text.charCodeAt(i);
		if (code === CC_BACKSLASH) i = escapeEnd(text, i);
		else if (isNameCode(code)) i++;
		else break;
	}
	return Math.min(i, text.length);
}

/**
 * Whether `name` is spelled as a custom property's: `--` and the rest, which
 * CSS keeps case-sensitive and never folds. Whether the rest is a name is the
 * caller's: a key that is no name at all is reported where it is read.
 */
export function isCustomPropertyName(name: string): boolean {
	return name.startsWith("--");
}

/**
 * Whether all of `text` is one CSS identifier that more CSS can follow. A
 * backslash at its end is no escape here: it would take what comes next, the `]`
 * this puts there. A space would not do: it is part of a hex escape it follows.
 */
export function isIdentifier(text: string): boolean {
	return nameEnd(`${text}]`, 0) === text.length;
}

/**
 * Conservative CSS custom-ident grammar (letter, then letters/digits/_/-).
 * Shared by the layout utilities (@container/@anchor names) and the variant
 * resolver (named containers) to prevent at-rule/selector injection.
 */
export const CSS_CUSTOM_IDENT_RE = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

/**
 * The name characters `\w` misses, as the body of a character class: splice it
 * inside `[…]` and compile the regex with the `u` flag.
 *
 * A CSS identifier may carry any non-ASCII letter, mark or digit, so `ふわっ` is
 * a name CSS accepts — `@animate { ふわっ { … } }` emits `.animate-ふわっ`, and
 * lightningcss parses it. Every textual reader of a name has to accept the
 * same set — so it splices this class rather than spelling its own — or such
 * a name goes missing in a way nothing reports.
 *
 * Letters, marks and digits, and no punctuation. CSS's own set is a list of
 * codepoint ranges and taking it literally is what would blow the scan up: it
 * runs from U+3001, so `、` and `。` are ident characters to CSS and a page of
 * Japanese prose becomes one enormous token. Matching by category instead keeps
 * a sentence splitting into words, the way an English one already does.
 *
 * Three characters are letters to Unicode and not to CSS — `ª`, `µ`, `º` — so a
 * token carrying one is read as a name that resolves to nothing, which is what
 * every other word in a scanned file already is.
 */
export const CSS_NAME_CHARS = String.raw`\p{L}\p{M}\p{Nd}`;

/**
 * {@link CSS_NAME_CHARS} as a whole character class, `_` and `-` included —
 * spliced by every reader whose grammar is a run of name characters. Compile
 * with the `u` flag.
 */
export const CSS_NAME_CLASS = String.raw`[\w${CSS_NAME_CHARS}-]`;

/**
 * The characters that can open a name, as a whole character class: `_` and a
 * letter or mark. A digit may not open one, and neither may a `-` that no name
 * start follows. Compile with the `u` flag.
 */
export const CSS_NAME_START_CLASS = String.raw`[_\p{L}\p{M}]`;

/**
 * One name, all name characters: the single predicate for a name a directive
 * gives a token.
 *
 * There is one set of name characters, not one per layer. A directive that
 * accepted a name outside {@link CSS_NAME_CHARS} would emit a token and a class
 * that the markup scanner cannot read back — `@animate { 🌀 { … } }` would emit
 * `.animate-🌀` while `class="animate-🌀"` scans as the truncated `animate-`,
 * so the class would compile from nothing but a hand-written name and the lint
 * rules would call every real use of it unknown. A name outside this set is
 * therefore reported (RI-1035) rather than accepted; one inside it is accepted
 * everywhere, which is why `café` and `ふわっ` are keys in every directive and
 * not only in `@animate`.
 */
export const CSS_NAME_RE = new RegExp(`^${CSS_NAME_CLASS}+$`, "u");
