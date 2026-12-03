/**
 * Selector text — what lands inside a selector or an at-rule prelude: one
 * policy for it, and one reading of it.
 *
 * Every spelling that takes such text — the arbitrary variant, the compound
 * brackets, `supports-[…]`, a `@custom` declaration — is judged here. None of
 * `{`, `}` or `;` is ever valid selector text (`refusalOf`, vocabulary/rule-text.ts,
 * the same reading a declaration value is refused by), and a delimiter left
 * open is what lets a bracket close the `:has()` it sits in and open a rule of
 * its own — so the answer is the same everywhere: text like that resolves to
 * nothing, and the class that carries it is reported as an unknown variant.
 *
 * What in that text is syntax is read by one walk, the class grammar's
 * (vocabulary/grammar.ts, `walkClass`), since the text is a class's bracket:
 * an escaped character and a closed quoted string are text, and a quote that
 * never closes is an ordinary character. So `[data-x="a&b"]` holds no nesting
 * selector, and `[data-x=")"]` closes every parenthesis it opens. Every reader
 * of a selector — the cascade's variant wrappers (cascade/wrappers.ts), the
 * merge's question of where a variant's rule lands (merge/variants.ts), and the
 * nesting chain a stylesheet `@apply` composes (cascade/apply-plan.ts, through
 * cascade/selectors.ts) — reads its lists, its compounds and its `&` here, so a fix made for one reaches all
 * of them. A comment is not read: the selectors the engine reads arrive without
 * one, PostCSS and the directive reader having taken them out.
 *
 * It sits in the vocabulary, below the cascade and the merge, because both read
 * it, and the merge ships to the browser: browser-safe, importing the
 * vocabulary and the leaves only. What only the cascade does with selector
 * text — composing it, and the `@custom` policy — is cascade/selectors.ts'.
 */

import {
	CC_AMPERSAND,
	CC_COLON,
	CC_COMMA,
	CC_GREATER_THAN,
	CC_PLUS,
	CC_TILDE,
	isCSSWhitespace,
	trimCSSWhitespace,
} from "../chars.js";
import type { Visit } from "../css/lexer.js";
import { splitClassTopLevel, walkClass } from "./grammar.js";
import { decodeArbitraryValue, foldConfusables, refusalOf } from "./rule-text.js";

/** Maximum length of an arbitrary variant, whose text comes from scanned markup
 *  and is repeated in every rule that uses it. */
const MAX_ARBITRARY_VARIANT_LENGTH = 500;

/** The at-rules that can hold a rule. Anything else — `@import`, `@charset` —
 *  is a statement, and emitting one around a rule is an injection rather than
 *  a condition. */
const SAFE_AT_RULE_RE = /^@(?:media|supports|container|layer)\b/;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** The nesting selector, where it is syntax. */
const isNestingSelector: Visit = (code) => code === CC_AMPERSAND;

/**
 * Where the nesting selector stands in selector text: every `&` that is syntax.
 * `&:hover` holds one at 0; `[data-x="a&b"]` and `.a\&b` hold none, because
 * the `&` there is text the selector compares against.
 */
export function nestingSelectors(text: string): number[] {
	const found: number[] = [];
	if (!text.includes("&")) return found;
	walkClass(
		text,
		(code, i) => {
			if (code === CC_AMPERSAND) found.push(i);
			return undefined;
		},
		"always",
	);
	return found;
}

/** Whether selector text places the element itself — holds a nesting selector ({@link nestingSelectors}). */
export function hasNestingSelector(text: string): boolean {
	return text.includes("&") && walkClass(text, isNestingSelector, "always") !== -1;
}

/**
 * The branches of a selector list, split at each `,` outside parentheses,
 * brackets, strings and escapes, each trimmed, an empty one dropped.
 */
export function splitSelectorList(selector: string): string[] {
	return splitClassTopLevel(selector, (code) => code === CC_COMMA, "always")
		.map(trimCSSWhitespace)
		.filter(Boolean);
}

/**
 * Whether a selector written against `&` styles the element `&` stands for. A
 * selector matches the last compound of each of its branches, so the element
 * is styled when that compound holds the nesting selector at its own level,
 * with no pseudo-element after it: `&:hover`, `.dark &` and `&:has(> img)` do,
 * while `& p`, `& > *`, `:is(& > *)` and `&::before` style another element.
 */
export function stylesSubject(selector: string): boolean {
	return splitSelectorList(selector).every((branch) => {
		let subject = false;
		walkClass(
			branch,
			(code, i, parens, brackets) => {
				if (parens + brackets !== 0) return undefined;
				if (code === CC_AMPERSAND) subject = true;
				else if (
					isCSSWhitespace(code) ||
					code === CC_GREATER_THAN ||
					code === CC_PLUS ||
					code === CC_TILDE ||
					(code === CC_COLON && branch.charCodeAt(i + 1) === CC_COLON)
				) {
					subject = false;
				}
				return undefined;
			},
			"always",
		);
		return subject;
	});
}

// ---------------------------------------------------------------------------
// The policy
// ---------------------------------------------------------------------------

/**
 * Text as written, judged as selector text: itself when it is not empty, not
 * past `max`, holds no structure-breaker (a fullwidth form included) and closes
 * every delimiter it opens — each paren and bracket by its own closer, and each
 * quote — and null otherwise. What a `@custom` declaration's selector and at-rule
 * are held to, with nothing decoded, because a declaration is CSS the author
 * wrote and an underscore in it is an underscore. An at-keyword is no refusal
 * here: an at-rule is what this text may be ({@link atRuleText}).
 */
export function plainSelectorText(text: string, max: number): string | null {
	if (!text || text.length > max) return null;
	const refusal = refusalOf(foldConfusables(text));
	return refusal === "structure" || refusal === "unclosed" ? null : text;
}

/**
 * A `[…]` variant's payload as selector text: decoded the way every arbitrary
 * value is (underscores to spaces, so `has-[.a_.b]` can express `:has(.a .b)`),
 * then held to {@link plainSelectorText}. The cap is measured on the bracket as
 * scanned, which is what the cap is about.
 */
export function bracketSelectorText(bracket: string): string | null {
	const inner = bracket.slice(1, -1);
	if (!inner || inner.length > MAX_ARBITRARY_VARIANT_LENGTH) return null;
	return plainSelectorText(decodeArbitraryValue(inner), MAX_ARBITRARY_VARIANT_LENGTH);
}

/** `text` when it is an at-rule prelude that can wrap a rule, null when it is not. */
export function atRuleText(text: string): string | null {
	return SAFE_AT_RULE_RE.test(text) ? text : null;
}

/**
 * The selector an arbitrary variant's text puts its rule under, written
 * against `&`, for text that is no at-rule. Text holding the nesting selector
 * places the element itself, and is the template as written (`&_p` is `& p`,
 * `.dark_&` is `.dark &`); a leading combinator relates another element to it
 * (`>div` is `& >div`); anything else is a test on the element (`.active` is
 * `&:is(.active)`).
 *
 */
function arbitrarySelector(text: string): string {
	if (hasNestingSelector(text)) return text;
	const first = text.charCodeAt(0);
	if (first === CC_GREATER_THAN || first === CC_PLUS || first === CC_TILDE) return `& ${text}`;
	return `&:is(${text})`;
}

/** What an arbitrary `[…]` variant reads as: an at-rule around its rule, or the selector it puts the rule under. */
export type ArbitraryVariant = { readonly atRule: string } | { readonly selector: string };

/**
 * An arbitrary `[…]` variant, read: its text decoded and judged as selector
 * text ({@link bracketSelectorText}), then an at-rule that can wrap a rule
 * (`[@media(…)]`, {@link atRuleText}) or the selector it puts the rule under,
 * written against `&` ({@link arbitrarySelector}). Null for text either
 * refuses, which resolves to no rule at all.
 *
 * The one reading of a bracket variant: the cascade wraps the rule in it
 * (cascade/variants.ts), and `ri()` asks of the same answer whether the rule
 * stays on the element ({@link stylesSubject}, merge/variants.ts), so the two
 * cannot read a bracket two ways.
 */
export function readArbitraryVariant(bracket: string): ArbitraryVariant | null {
	const text = bracketSelectorText(bracket);
	if (text === null) return null;
	if (text.startsWith("@")) return atRuleText(text) === null ? null : { atRule: text };
	return { selector: arbitrarySelector(text) };
}
