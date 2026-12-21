/**
 * CSS escapes, both ways: an identifier or a string serialized so it reads
 * back as written, and an identifier or a string as written read back into
 * the characters it stands for.
 *
 * Serializing follows CSS Syntax Module Level 3, section 4.3.11
 * (https://www.w3.org/TR/css-syntax-3/#escape-a-character); reading follows
 * its "consume an escaped code point"
 * (https://www.w3.org/TR/css-syntax-3/#consume-escaped-code-point). Null bytes
 * are replaced with U+FFFD per the spec's input preprocessing rules. It reads
 * only the character classes, so every layer can hold it.
 */

import {
	CC_ASCII_MAX,
	CC_HYPHEN,
	CC_NUL,
	CC_SPACE,
	CC_TAB,
	CC_UNDERSCORE,
	isCSSLineBreak,
	isCSSWhitespace,
	isDigitCode,
	isHexDigitCode,
	isLetterCode,
} from "../chars.js";

/** Whether a selector writes a character as a hex escape: a digit that would open a name, or a control character other than a tab or a line break. */
function isHexEscaped(code: number): boolean {
	if (code === CC_TAB || isCSSLineBreak(code)) return false;
	return isDigitCode(code) || code < CC_SPACE || code === CC_ASCII_MAX;
}

/**
 * Escape a class name for use as a CSS selector.
 *
 * Single charCodeAt pass with CSS.escape-aligned semantics:
 * - `-`, `_`, ASCII alphanumerics, and everything ≥ U+0080 pass through.
 * - NUL → U+FFFD (invalid in CSS identifiers).
 * - A digit in lead position (`2xl`) or after a lead `-` (`-2xl`) → `\<hex> `
 *   (the trailing space terminates the hex escape per the CSS spec).
 * - Tab/LF/FF/CR/space stay backslash-prefixed (`\<char>`) — the historical
 *   output shape; the scanner never produces class names containing them, so
 *   hex-escaping would only churn emitted bytes.
 * - Remaining control characters (U+0001–U+001F, U+007F) → `\<hex> `.
 * - Every other ASCII character → `\<char>`, covering selector metacharacters
 *   (`= ^ $ |` for data/aria attribute variants, `&` for CSS Nesting, …).
 */
export function escapeSelector(raw: string): string {
	let out: string[] | null = null;
	let runStart = 0;
	for (let i = 0; i < raw.length; i++) {
		const code = raw.charCodeAt(i);
		if (
			isLetterCode(code) ||
			code === CC_HYPHEN ||
			code === CC_UNDERSCORE ||
			code > CC_ASCII_MAX // non-ASCII (incl. surrogate halves) is ident-safe raw
		) {
			continue;
		}
		if (isDigitCode(code) && i !== 0 && !(i === 1 && raw.charCodeAt(0) === CC_HYPHEN)) {
			continue;
		}
		let escaped: string;
		if (code === CC_NUL) {
			escaped = "\uFFFD";
		} else if (isHexEscaped(code)) {
			escaped = `\\${code.toString(16)} `;
		} else {
			escaped = `\\${raw[i]}`;
		}
		if (out === null) out = [];
		out.push(raw.slice(runStart, i), escaped);
		runStart = i + 1;
	}
	// Fast path: nothing needed escaping — return the input untouched.
	if (out === null) return raw;
	out.push(raw.slice(runStart));
	return out.join("");
}

/**
 * Escape text for the inside of a double-quoted CSS string, so it cannot end
 * the string or the declaration holding it: a backslash and a double quote
 * are backslash-escaped, and NUL, line feed and carriage return — which a CSS
 * string cannot hold raw — are written as hex escapes, each with the space that
 * ends it, so a hex digit after one stays its own character. The font emitter
 * writes every family name and every face URL through it.
 */
function escapeCSSString(text: string): string {
	return text
		.replace(/\\/g, "\\\\")
		.replace(/"/g, '\\"')
		.replace(/\0/g, "\\0 ")
		.replace(/\n/g, "\\a ")
		.replace(/\r/g, "\\d ");
}

/** `text` as a CSS string: double-quoted, written through {@link escapeCSSString}. */
export function quoteCSSString(text: string): string {
	return `"${escapeCSSString(text)}"`;
}

/**
 * One escape as written: `\` and 1–6 hex digits with the one whitespace that
 * may end them (a CRLF is one), `\` and a line break, or `\` and any other
 * character. {@link escapeEnd} ends a hex escape by the same rule.
 */
const ESCAPE_RE = /\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[\n\r\f])|(.))/gs;

/**
 * Just past the escape whose `\` is at `backslashAt`: a `\` and 1–6 hex digits
 * with the one CSS whitespace that may end them — a CRLF is one — as
 * "consume an escaped code point" reads it; a `\` and any other character,
 * which is that character as text; or a `\` that ends the text, alone.
 *
 * For a reader that has to know how long an escape is, not only that one
 * starts, as the escape reader below decodes by it. A vertical tab, which
 * ASCII `\s` matches, is no CSS whitespace, and ends nothing.
 */
export function escapeEnd(text: string, backslashAt: number): number {
	let i = backslashAt + 1;
	if (i >= text.length) return i;
	if (!isHexDigitCode(text.charCodeAt(i))) return i + 1;
	const lastHex = Math.min(text.length, i + 6);
	while (i < lastHex && isHexDigitCode(text.charCodeAt(i))) i++;
	if (text.startsWith("\r\n", i)) return i + 2;
	return i < text.length && isCSSWhitespace(text.charCodeAt(i)) ? i + 1 : i;
}

/** The highest code point there is. */
const MAX_CODE_POINT = 0x10ffff;

/**
 * The character a hex escape stands for: U+FFFD for zero, a surrogate, or a
 * number past the last code point, as the specification says — it is a
 * replacement, not an error, so a stray `\110000` in a key reads as a
 * character rather than throwing out of the compile.
 */
function escapedCodePoint(hex: string): string {
	const code = Number.parseInt(hex, 16);
	const invalid = code === 0 || (code >= 0xd800 && code <= 0xdfff) || code > MAX_CODE_POINT;
	return invalid ? "\uFFFD" : String.fromCodePoint(code);
}

function resolveEscapes(text: string, inString: boolean): string {
	if (!text.includes("\\")) return text;
	return text.replace(ESCAPE_RE, (_all, hex?: string, lineBreak?: string, literal?: string) => {
		if (hex !== undefined) return escapedCodePoint(hex);
		if (lineBreak !== undefined) return inString ? "" : lineBreak;
		return literal as string;
	});
}

/**
 * A CSS identifier's escapes, resolved to the characters they stand for.
 *
 * A scale key is written as a CSS property name, and a property name may not
 * begin with a digit — so `2xl: 96rem;` makes the whole file unparseable to a
 * formatter. CSS's own answer is an escape: `\32 xl` *is* `2xl`, and the file
 * stays valid. This is what makes the two spellings the same token.
 *
 * Two forms, both from the CSS syntax spec:
 *
 * - `\` + 1–6 hex digits, ended by an optional single whitespace. The space is
 *   a delimiter, not content, which is why `\32 xl` is three characters and not
 *   four — the most common way to get this wrong.
 * - `\` + any other single character, which stands for itself.
 *
 * Left alone when there is no backslash, so the ordinary key costs nothing.
 */
export function unescapeIdent(text: string): string {
	return resolveEscapes(text, false);
}

/**
 * A name written as a CSS identifier — the inverse of {@link unescapeIdent}
 * for the names a scale key holds. An identifier may not begin with a digit,
 * nor with a hyphen and a digit, so that digit is written as its hex escape and
 * the space that ends one: `2xl` is `\32 xl`, which every formatter parses and
 * the engine reads back as `2xl`. Every other name is left as it is.
 */
export function escapeIdent(name: string): string {
	const at = name.startsWith("-") ? 1 : 0;
	const code = name.charCodeAt(at);
	if (!isDigitCode(code)) return name;
	return `${name.slice(0, at)}\\${code.toString(16)} ${name.slice(at + 1)}`;
}

/**
 * A CSS string's contents — between its quotes, as written — with its escapes
 * resolved: a hex escape is the character it names, as in an identifier, a
 * backslash before a line break continues the string onto the next line and
 * stands for nothing, and a backslash before any other character is that
 * character, so `"a\"b"` is `a"b`.
 */
export function unescapeString(text: string): string {
	return resolveEscapes(text, true);
}

/**
 * `text` with its quotes taken off: every `"` and `'`, wherever it stands. For
 * a value that cannot hold a quote of its own (a font family, a face path, a
 * `@register` syntax), where that is the same as taking off a matched pair.
 */
export function unquote(text: string): string {
	return text.replace(/["']/g, "");
}
