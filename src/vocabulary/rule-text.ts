/**
 * The text a class writes into a rule, read once for every place it lands
 * ({@link ruleText}): an arbitrary value, a value after a `/`, a variant's
 * selector, a `@custom` declaration's selector, a functional utility's bare
 * suffix.
 *
 * Each lands in a stylesheet, where a `;` ends a declaration and a delimiter
 * left open holds the rest of the file. A class whose text cannot be written is
 * refused whole, never edited: taking a part out writes what nobody wrote, and
 * what is left can spell what was taken out. So every place reads its text the
 * same way, in one order — capped, cleaned, decoded, then refused — and the
 * refusal reads the very text the rule takes. What differs between places is
 * data, one policy per {@link RuleTextKind}, never the order of the steps.
 *
 * Browser-safe, importing the class grammar and the leaves only.
 */

import { asciiLowercase, CC_AT, CC_PAREN_OPEN } from "../chars.js";
import { CSS_WHITESPACE_CHARS, CSS_WHITESPACE_CLASS } from "../css/whitespace.js";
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
function foldConfusables(text: string): string {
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

/** The refusals in the order one is named: the first that holds is the answer. */
const REFUSALS: readonly Refusal[] = ["structure", "unclosed", "at-rule", "vector"];

/** Whether folded text holds what each {@link Refusal} names. */
const HOLDS: Readonly<Record<Refusal, (folded: string) => boolean>> = {
	structure: (folded) => STRUCTURE_BREAK_RE.test(folded),
	unclosed: (folded) => !closesEveryDelimiter(folded),
	"at-rule": holdsAtRule,
	vector: holdsVector,
};

/** The first of `refuses` that `folded` holds, in {@link REFUSALS} order, or null. */
function refusalIn(folded: string, refuses: ReadonlySet<Refusal>): Refusal | null {
	for (const refusal of REFUSALS) {
		if (refuses.has(refusal) && HOLDS[refusal](folded)) return refusal;
	}
	return null;
}

const EVERY_REFUSAL: ReadonlySet<Refusal> = new Set(REFUSALS);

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
function decodeArbitraryValue(value: string): string {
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
// The text a rule takes
// ---------------------------------------------------------------------------

/** The longest arbitrary text, as written, a class may write into a rule: a value or a variant's selector. */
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
 * Where a class's text is written, which decides how it is read:
 *
 * - `value`: a declaration's value, what a bracket or an arbitrary property
 *   holds. Cleaned and decoded, and refused for anything a {@link Refusal}
 *   names.
 * - `slash-value`: a bracket after a `/` — a modifier, a line height, a fluid
 *   endpoint — read as a `value` is, except that text cleaning would change is
 *   refused: an alpha or a length there has to read as written.
 * - `selector`: a `[…]` variant's text, decoded (`has-[.a_.b]` is `:has(.a .b)`)
 *   and written as decoded. Selector text may be an at-rule, so only structure
 *   and a delimiter left open refuse it. It is repeated in every rule that uses
 *   it, so the decoded text is held to the cap as well as the written one.
 * - `declared-selector`: a `@custom` declaration's selector or at-rule, CSS the
 *   author wrote: nothing decoded, so an underscore is an underscore, and refused
 *   as a `selector` is. Its length is the declaration's to cap (RI-1016).
 * - `suffix`: a functional `@utility`'s bare suffix (`glow-4`), written as is and
 *   refused for anything a {@link Refusal} names.
 *
 * Text written as is keeps its confusables and control characters, and is
 * refused for what it holds once they are folded.
 */
export type RuleTextKind = "value" | "slash-value" | "selector" | "declared-selector" | "suffix";

/**
 * Why a rule takes no text: a {@link Refusal} of what it holds, or its shape —
 * nothing to write (`empty`), past the cap (`too-long`), or changed by cleaning
 * where it has to read as written (`unclean`).
 */
export type NoRuleText = Refusal | "empty" | "too-long" | "unclean";

/** The text a rule takes, or why it takes none. */
export type RuleText =
	| { readonly text: string; readonly refused: null }
	| { readonly text: null; readonly refused: NoRuleText };

/** How one {@link RuleTextKind} reads its text. */
interface TextPolicy {
	/** The longest text taken as written. */
	readonly max: number;
	/** Whether the text the rule takes is held to the cap too. */
	readonly capsRuleText: boolean;
	/** Text cleaning would change: cleaned and written so, refused, or kept as written. */
	readonly unclean: "clean" | "refuse" | "keep";
	/** Whether the arbitrary spelling is decoded ({@link decodeArbitraryValue}). */
	readonly decode: boolean;
	/** What the text is refused for. */
	readonly refuses: ReadonlySet<Refusal>;
}

const SELECTOR_REFUSALS: ReadonlySet<Refusal> = new Set<Refusal>(["structure", "unclosed"]);

const VALUE: TextPolicy = {
	max: MAX_ARBITRARY_VALUE_LENGTH,
	capsRuleText: false,
	unclean: "clean",
	decode: true,
	refuses: EVERY_REFUSAL,
};

const POLICIES: Readonly<Record<RuleTextKind, TextPolicy>> = {
	value: VALUE,
	"slash-value": { ...VALUE, unclean: "refuse" },
	selector: { ...VALUE, capsRuleText: true, unclean: "keep", refuses: SELECTOR_REFUSALS },
	"declared-selector": {
		max: Number.POSITIVE_INFINITY,
		capsRuleText: false,
		unclean: "keep",
		decode: false,
		refuses: SELECTOR_REFUSALS,
	},
	suffix: {
		max: Number.POSITIVE_INFINITY,
		capsRuleText: false,
		unclean: "keep",
		decode: false,
		refuses: EVERY_REFUSAL,
	},
};

/**
 * What RI-1002 reads: a value's policy at any length, because a class that
 * holds a refused character is told why however long it is.
 */
const REPORTED: TextPolicy = { ...VALUE, max: Number.POSITIVE_INFINITY };

/** No text, and why. */
function refused(why: NoRuleText): RuleText {
	return { text: null, refused: why };
}

/** {@link ruleText} under one policy: capped, cleaned, decoded, then refused, in that order. */
function readText(written: string, policy: TextPolicy): RuleText {
	if (written.length > policy.max) return refused("too-long");
	let text = written;
	if (policy.unclean !== "keep") {
		const cleaned = cleanText(written);
		if (cleaned !== written && policy.unclean === "refuse") return refused("unclean");
		text = cleaned;
	}
	if (text === "") return refused("empty");
	if (policy.decode) text = decodeArbitraryValue(text);
	if (policy.capsRuleText && text.length > policy.max) return refused("too-long");
	// Cleaned text is folded already; text kept as written is refused as folded.
	const refusal = refusalIn(
		policy.unclean === "keep" ? foldConfusables(text) : text,
		policy.refuses,
	);
	return refusal === null ? { text, refused: null } : refused(refusal);
}

/**
 * The text a rule takes for `written`, written where `kind` says, or why it
 * takes none. `written` is the text alone: a bracket's or a hint's delimiters
 * are the caller's to take off.
 */
export function ruleText(written: string, kind: RuleTextKind): RuleText {
	return readText(written, POLICIES[kind]);
}

/**
 * Why a class's text, as written, would be refused, read as a value is at any
 * length: what the engine reports (RI-1002).
 */
export function refusalOfWritten(text: string): Refusal | null {
	const why = readText(text, REPORTED).refused;
	return isRefusal(why) ? why : null;
}

/** Whether a rule takes no text for what the text holds, rather than for its shape. */
function isRefusal(why: NoRuleText | null): why is Refusal {
	return why !== null && (REFUSALS as readonly NoRuleText[]).includes(why);
}

/**
 * The text a declaration takes for one `[…]` ({@link ruleText}, `value`), or null
 * for a token that is not one bracket: `[3px]/[7]` is a value and a modifier.
 */
export function bracketText(token: string): string | null {
	if (!isBracketed(token) || modifierIndex(token) !== -1) return null;
	return ruleText(token.slice(1, -1), "value").text;
}

/**
 * A `[…]` written after a `/` — a modifier, a line height, a second fluid
 * endpoint — read as a value ({@link ruleText}, `slash-value`), or null. A
 * modifier carries no hint, so a bracket that opens with one is refused.
 */
export function readBracketAfterSlash(token: string): string | null {
	if (!isBracketed(token)) return null;
	const parts = arbitraryParts(token);
	if (parts === null || parts.hint !== null || parts.modifier !== null) return null;
	return ruleText(parts.written, "slash-value").text;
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
