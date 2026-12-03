/**
 * Composing selector text, the cascade's: a template filled with its subject,
 * a state written onto every branch, a chain of nested selectors read as CSS
 * nesting reads it, a relational bracket's `&` as the universal subject — and
 * the `@custom` variant's length policy.
 *
 * What in selector text is syntax is the vocabulary's one reading of it
 * (vocabulary/selector-text.ts), which the merge shares; this is what only the
 * cascade does with that reading.
 */

import { CC_COLON, CC_COMMA, trimCSSWhitespaceEnd } from "../chars.js";
import { classTopLevelIndexOf, walkClass } from "../vocabulary/grammar.js";
import {
	hasNestingSelector,
	nestingSelectors,
	splitSelectorList,
} from "../vocabulary/selector-text.js";

/**
 * Maximum length of a `@custom` variant, at-rule included — the limit
 * docs/theming.md states and RI-1016 reports.
 *
 * Longer than the arbitrary-variant cap on purpose. That cap exists because a
 * scanned bracket is anyone's text, repeated in every rule that uses it; a
 * `@custom` selector is the project's own, written once and deliberately, and a
 * list of states under one name is exactly what the directive is for. The
 * length check that reports a `@custom` variant (RI-1016) and the selector
 * policy that judges its text both hold it to this one cap, so a declaration
 * the first accepts is never dropped by the second — silently, with every use
 * of it reported as an unknown variant.
 */
export const MAX_CUSTOM_VARIANT_LENGTH = 2_000;

/**
 * `template` with every `&` that is the nesting selector replaced by `subject`.
 * One inside a quoted string or escaped with `\` is text, not a selector —
 * `[data-x="a&b"]` compares against the three characters `a&b`, and writing
 * the subject into it would match nothing.
 */
export function fillTemplate(template: string, subject: string): string {
	let out = "";
	let at = 0;
	for (const i of nestingSelectors(template)) {
		out += template.slice(at, i) + subject;
		at = i + 1;
	}
	return out + template.slice(at);
}

/** Whether selector text is a list — holds a `,` outside every paren and bracket — rather than one selector. */
export function isSelectorList(text: string): boolean {
	return text.includes(",") && classTopLevelIndexOf(text, CC_COMMA, "always") !== -1;
}

/**
 * Whether selector text holds a pseudo-element: a `::` that is syntax, at any
 * depth. `::before` and `:not(::before)` do; `[data-x="a::b"]` and `.a\:\:b` do
 * not, because those colons are text the selector compares against.
 */
export function holdsPseudoElement(text: string): boolean {
	return (
		text.includes("::") &&
		walkClass(
			text,
			(code, i) => code === CC_COLON && text.charCodeAt(i + 1) === CC_COLON,
			"always",
		) !== -1
	);
}

// ---------------------------------------------------------------------------
// Composing
// ---------------------------------------------------------------------------

/**
 * `selector` with `state` written onto the element each of its branches
 * matches: `.card, .panel` in `:hover` is `.card:hover, .panel:hover`.
 */
export function withState(selector: string, state: string): string {
	return splitSelectorList(selector)
		.map((branch) => `${branch}${state}`)
		.join(", ");
}

/**
 * The selector a rule nested in others matches, as CSS nesting reads the chain
 * of their selectors, outermost first: each branch of a level is composed under
 * each branch of the level above, in its `&` when it holds one and as a
 * descendant when it does not. `["h1, h2", "&:hover"]` is `h1:hover, h2:hover`,
 * `[".card", ".title"]` is `.card .title`, and `[".card", ".x &"]` is
 * `.x .card`.
 */
export function nestedSelector(chain: readonly string[]): string {
	if (chain.length === 0) return "";
	let branches = splitSelectorList(chain[0]);
	for (let level = 1; level < chain.length; level++) {
		const children = splitSelectorList(chain[level]);
		const next: string[] = [];
		for (const parent of branches) {
			for (const child of children) {
				next.push(hasNestingSelector(child) ? fillTemplate(child, parent) : `${parent} ${child}`);
			}
		}
		branches = next;
	}
	return branches.join(", ");
}

// ---------------------------------------------------------------------------
// The universal subject
// ---------------------------------------------------------------------------

/** One combinator character — the ones CSS serializes with a space either side.
 *  A pattern rather than a set test, so the empty string at the edges of a
 *  selector is not a member (`">+~".includes("")` is true). */
const COMBINATOR_RE = /^[>+~]$/;

/** A compound selector's later parts, which imply the universal before them:
 *  `*.foo` is `.foo`, `*:hover` is `:hover`. */
const IMPLIED_UNIVERSAL_RE = /^[.#[:]/;

/**
 * A relational bracket's selector with its `&` rewritten as the subject the
 * enclosing prefix tests: the universal selector.
 *
 * `has-[&_p]` asks whether this element *contains* a `p`, so the `&` inside the
 * bracket is not the element being styled — `:has(& p)` is not valid in the flat
 * CSS this emits, and an element cannot contain itself. Tailwind reads it as the
 * universal selector (`has-[&_p]` → `:has(* p)`, `in-[.foo_&]` →
 * `:where(.foo *)`), and so does this. The prefixes that ANCHOR rather than wrap
 * — `group-`, `peer-` — put the anchor there instead, which is their own
 * substitution.
 *
 * Written the way CSS serializes what is replaced, so these match Tailwind byte
 * for byte: the universal is dropped where the part after it implies it
 * (`[&.foo]` is `.foo`, not `*.foo`) and a combinator the subject now abuts gets
 * its spaces (`[&>div]` is `* > div`, `[.a>&]` is `.a > *`). A combinator
 * elsewhere in the selector is the author's own text and is passed through as
 * written, as every other arbitrary selector is.
 */
export function subjectAsUniversal(selector: string): string {
	let out = "";
	let at = 0;
	for (const i of nestingSelectors(selector)) {
		out += selector.slice(at, i);
		at = i + 1;
		const previous = out.at(-1) ?? "";
		if (COMBINATOR_RE.test(previous)) {
			// Nothing before the combinator means nothing to separate from it, so no
			// leading space is introduced.
			const head = trimCSSWhitespaceEnd(out.slice(0, -1));
			out = head === "" ? `${previous} ` : `${head} ${previous} `;
		}
		const next = selector[i + 1] ?? "";
		// Exclusive by construction: `next` is one character, so it cannot both
		// imply the universal and be a combinator.
		if (IMPLIED_UNIVERSAL_RE.test(next)) continue;
		out += "*";
		if (COMBINATOR_RE.test(next)) {
			out += ` ${next} `;
			at = i + 2;
		}
	}
	return out + selector.slice(at);
}
