/**
 * A class's text written into a rule: what refuses it, how it decodes, and the
 * text a declaration takes.
 *
 * An arbitrary value, an arbitrary property's value, a functional utility's bare
 * suffix and a variant's selector text all land in a stylesheet, where a `;`
 * ends a declaration and a delimiter left open holds the rest of the file. A
 * class whose text cannot be written is refused whole, never edited: taking a
 * part out writes what nobody wrote, and what is left can spell what was taken
 * out. So {@link refusalOf} reads the text as it would be written, folded and
 * decoded, and {@link declarationText} answers with that same text.
 *
 * Browser-safe, importing the class grammar and the leaves only: selector text
 * (vocabulary/selector-text.ts) reads it, and `ri()` reads selector text.
 */

import {
	asciiLowercase,
	CC_AT,
	CC_PAREN_OPEN,
	CSS_WHITESPACE_CHARS,
	CSS_WHITESPACE_CLASS,
} from "../chars.js";
import { unescapeIdent } from "../css/escape.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { arbitraryParts } from "./arbitrary.js";
import {
	closesEveryDelimiter,
	isBracketed,
	modifierIndex,
	varShorthand,
	walkClass,
} from "./grammar.js";
import { addWhitespaceAroundMathOperators } from "./math-operators.js";

// ---------------------------------------------------------------------------
// The refusal
// ---------------------------------------------------------------------------

/**
 * Why text cannot be written into a rule:
 *
 * - `structure`: it holds `;`, `{` or `}`, which end a declaration or a rule,
 *   inside a string too.
 * - `unclosed`: it leaves a delimiter open, which CSS reads as holding the rest
 *   of the stylesheet ({@link closesEveryDelimiter}). `bg-[rgb(0_0_0]` would
 *   write `background-color: rgb(0 0 0;`.
 * - `at-rule`: it holds an at-keyword, where a rule of its own starts.
 * - `vector`: it spells `expression(`, `-moz-binding:`, or a `javascript:` or
 *   `data:` URL. Current browsers run none of them, and security scanners and
 *   compliance checklists still look for them.
 */
export type Refusal = "structure" | "unclosed" | "at-rule" | "vector";

const STRUCTURE_BREAK_RE = /[;{}]/;

/**
 * The fullwidth and small forms of ASCII punctuation, and the line and
 * paragraph separators: the structural confusables, which NFKC folds into the
 * ASCII they look like (a separator into a space).
 */
const CONFUSABLE_RE = /[\uff01-\uff5e\ufe10-\ufe6f\u2028\u2029]/g;

/**
 * `text` with its structural confusables folded, so `；` is the `;` it would
 * become. Only those ranges: NFKC over the whole value would also rewrite
 * ligatures, CJK and emoji in a `content` value or a font name.
 */
export function foldConfusables(text: string): string {
	return text.replace(CONFUSABLE_RE, (ch) =>
		ch === "\u2028" || ch === "\u2029" ? " " : ch.normalize("NFKC"),
	);
}

/**
 * What can follow an `@` to make it an at-keyword: a name's first character
 * (css/names.ts), a letter, a `-` or a `_`, or an escape. Not a digit: `@1` and
 * `@ x` are a lone `@`. Read on decoded text, where a `_` is one the author
 * escaped, because a bare one has become a space.
 */
const AT_NAME_START_RE = new RegExp(String.raw`(?!\p{Nd})${CSS_NAME_CLASS}|\\`, "u");

/**
 * An unquoted `url(`, read from its `url`, to the `)` that ends it: its text is
 * the URL's own, where an `@` is a path character (`url(/img/@2x.png)`). A
 * quoted URL is a string, which the walk skips anyway.
 */
const UNQUOTED_URL_RE = new RegExp(
	String.raw`(?<!${CSS_NAME_CLASS})url\(${CSS_WHITESPACE_CLASS}*[^"')${CSS_WHITESPACE_CHARS}][^)]*\)?`,
	"iuy",
);

/** Where the unquoted URL whose `(` is at `paren` ends, or -1 when no `url(` opens there. */
function unquotedURLEnd(text: string, paren: number): number {
	if (paren < 3) return -1;
	UNQUOTED_URL_RE.lastIndex = paren - 3;
	return UNQUOTED_URL_RE.test(text) ? UNQUOTED_URL_RE.lastIndex : -1;
}

/**
 * Whether text holds an at-keyword where CSS reads one: anywhere but in a quoted
 * string, an unquoted `url()` or an escape. In a string it is text, so
 * `content-['@import']` is a value.
 */
function holdsAtRule(text: string): boolean {
	if (!text.includes("@")) return false;
	const stop = walkClass(
		text,
		(code, i) => {
			if (code === CC_AT) return AT_NAME_START_RE.test(text[i + 1] ?? "");
			if (code !== CC_PAREN_OPEN) return undefined;
			const url = unquotedURLEnd(text, i);
			return url === -1 ? undefined : url;
		},
		"always",
	);
	return stop !== -1;
}

const WS = CSS_WHITESPACE_CLASS;

/** Text that may spell a vector: its name, or an escape that could spell one. */
const VECTOR_TRIGGER_RE = /\\|expression|-moz-binding|url/i;
/** A script or data URL, quoted or not: the string a `url()` holds is the URL. */
const URL_VECTOR_RE = new RegExp(
	String.raw`url${WS}*\(${WS}*['"]?${WS}*(?:javascript|data)${WS}*:`,
	"i",
);
/** A call or a property that runs something, tried at one position. */
const CODE_VECTOR_RE = new RegExp(String.raw`expression${WS}*\(|-moz-binding${WS}*:`, "iy");

/**
 * Whether text spells a vector ({@link Refusal}), read with its escapes resolved
 * so `\65xpression(` is the `expression(` CSS reads, while the text itself is
 * left as written. In a string, `expression(` is text: `content-['expression(1)']`
 * is a value.
 */
function holdsVector(text: string): boolean {
	if (!VECTOR_TRIGGER_RE.test(text)) return false;
	const spelled = unescapeIdent(text);
	if (URL_VECTOR_RE.test(spelled)) return true;
	return (
		walkClass(
			spelled,
			(_code, i) => {
				CODE_VECTOR_RE.lastIndex = i;
				return CODE_VECTOR_RE.test(spelled);
			},
			"always",
		) !== -1
	);
}

/**
 * Why `folded` cannot be written into a rule, or null when it can. `folded` has
 * been through {@link foldConfusables}. Structure and an open delimiter come
 * first because selector text, which may hold an at-rule, refuses only those.
 */
export function refusalOf(folded: string): Refusal | null {
	if (STRUCTURE_BREAK_RE.test(folded)) return "structure";
	if (!closesEveryDelimiter(folded)) return "unclosed";
	if (holdsAtRule(folded)) return "at-rule";
	return holdsVector(folded) ? "vector" : null;
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

/**
 * A value as an arbitrary value spells it, the inverse of
 * {@link decodeArbitraryValue}: each space `_`, and an `_` of its own `\_`.
 * `value`'s whitespace is single spaces, as a declaration value is read
 * (css/rule-body.ts).
 */
export function encodeArbitraryValue(value: string): string {
	return value.replaceAll("_", "\\_").replaceAll(" ", "_");
}

/**
 * Decode underscores in arbitrary values to spaces, as Tailwind does outside
 * `url()`; here a `url()` decodes too, a divergence docs/utilities.md records.
 * `\_` (escaped underscore) becomes a literal `_`. Regular `_` becomes a space,
 * except inside the custom-property name that opens a `var()`: a name never
 * contains a space, and `_` is a legal name character that the `(--my_pad)`
 * shorthand accepts, so `var(--my_pad)` keeps it.
 */
export function decodeArbitraryValue(value: string): string {
	// Fast path: no underscore means nothing to decode (escapes only matter
	// when they precede an underscore).
	if (!value.includes("_")) return addWhitespaceAroundMathOperators(value);
	let output = "";
	// True from the `--` that follows `var(` to the end of that name.
	let inVarName = false;
	for (let i = 0; i < value.length; i++) {
		const ch = value[i];
		if (ch === "\\" && value[i + 1] === "_") {
			output += "_";
			i++; // skip the underscore
			continue;
		}
		if (inVarName && (ch === "," || ch === ")" || ch === " ")) inVarName = false;
		if (ch === "_") {
			output += inVarName ? "_" : " ";
			continue;
		}
		// A function name is matched as CSS matches one, in any ASCII case: `VAR(--a_b)`.
		if (ch === "-" && value[i + 1] === "-" && asciiLowercase(output.slice(-4)) === "var(") {
			inVarName = true;
		}
		output += ch;
	}
	return addWhitespaceAroundMathOperators(output);
}

// ---------------------------------------------------------------------------
// The text a declaration takes
// ---------------------------------------------------------------------------

/** Maximum allowed length for arbitrary bracket values to prevent oversized CSS output. */
export const MAX_ARBITRARY_VALUE_LENGTH = 500;

/** Printable ASCII only: no control characters, no confusables to fold. */
const PLAIN_ARBITRARY_RE = /^[\x20-\x7e]*$/;

/** `text` with its confusables folded and its C0 and C1 control characters gone, which CSS has no use for and which could hide what the refusal looks for. */
function cleanText(text: string): string {
	if (PLAIN_ARBITRARY_RE.test(text)) return text;
	return Array.from(foldConfusables(text))
		.filter((ch) => {
			const code = ch.charCodeAt(0);
			return !((code >= 0x00 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f));
		})
		.join("");
}

/**
 * Why a class's text, as written, would be refused, read the way
 * {@link declarationText} reads it: what the engine reports (RI-1002).
 */
export function refusalOfWritten(text: string): Refusal | null {
	return refusalOf(decodeArbitraryValue(cleanText(text)));
}

/**
 * The text a declaration takes for `inner`, what a bracket or an arbitrary
 * property holds, or null when it can take none: empty, past the length cap, or
 * refused ({@link refusalOf}). `inner` carries no type hint: the split takes it
 * off first (vocabulary/arbitrary.ts).
 */
export function declarationText(inner: string): string | null {
	if (inner.length > MAX_ARBITRARY_VALUE_LENGTH) return null;
	const cleaned = cleanText(inner);
	if (cleaned === "") return null;
	const decoded = decodeArbitraryValue(cleaned);
	return refusalOf(decoded) === null ? decoded : null;
}

/**
 * {@link declarationText} of one `[…]`, or null for a token that is not one
 * bracket: `[3px]/[7]` is a value and a modifier.
 */
export function bracketText(token: string): string | null {
	if (!isBracketed(token) || modifierIndex(token) !== -1) return null;
	return declarationText(token.slice(1, -1));
}

/**
 * A `[…]` written after a `/` — a modifier, a line height, a second fluid
 * endpoint — read as a value, or null. A modifier carries no hint, so a bracket
 * that opens with one is refused, and so is one cleaning would change, because
 * what follows a `/` is an alpha or a length that has to read as written.
 */
export function readBracketAfterSlash(token: string): string | null {
	if (!isBracketed(token)) return null;
	const parts = arbitraryParts(token);
	if (parts === null || parts.hint !== null || parts.modifier !== null) return null;
	return cleanText(parts.written) === parts.written ? declarationText(parts.written) : null;
}

/**
 * The value written after a `/` as a bracket ({@link readBracketAfterSlash}) or
 * the `(--var)` shorthand, as CSS, or null for anything else: the arbitrary
 * half of every slot a class spells after its `/` — a text size's line height,
 * a fluid pair's end. A family whose slot reads one spelling only says so where
 * it reads it: an anchor name takes a bracket alone, a gradient's interpolation
 * a bracket or a method's name, an alpha a bracket through `readAlpha`.
 */
export function slashValue(token: string): string | null {
	return readBracketAfterSlash(token) ?? varShorthand(token);
}
