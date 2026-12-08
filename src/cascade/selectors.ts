/**
 * Composing selector text, the cascade's: a template filled with its subject,
 * once or under each branch of a list, a state written onto every branch, a
 * chain of nested selectors read as CSS nesting reads it, and a relational
 * bracket's `&` as the universal subject.
 *
 * What in selector text is syntax is the vocabulary's one reading of it
 * (vocabulary/selector-text.ts), which the merge shares; this is what only the
 * cascade does with that reading.
 */

import { trimCSSWhitespaceEnd } from "../css/whitespace.js";
import {
	hasNestingSelector,
	nestingSelectors,
	splitSelectorList,
} from "../vocabulary/selector-text.js";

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

/**
 * `template` filled with each branch of `selector`, the results joined as a
 * list: `:where(& > *)` over `.a, .b` is `:where(.a > *), :where(.b > *)`,
 * never one `:where()` whose list matches `.a` itself. What a wrapper's
 * selector does to the rule it wraps.
 */
export function fillEachBranch(template: string, selector: string): string {
	return splitSelectorList(selector)
		.map((branch) => fillTemplate(template, branch))
		.join(", ");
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
export function composeNesting(chain: readonly string[]): string {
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
