/**
 * The prefix families — variants spelled as a prefix plus something a table
 * cannot enumerate: a selector, an attribute, an `An+B`, another variant.
 */

import { escapeSelector } from "../../css/escape.js";
import { CSS_NAME_CLASS, isIdentifier } from "../../css/names.js";
import { RELATIONAL_NAME_RE } from "../../vocabulary/markers.js";
import {
	type RelationalBlock,
	relationalOrder,
	UNKNOWN_VARIANT_ORDER,
	type VariantOrder,
} from "../ordering.js";
import { rankedOrder } from "../variant-tiers.js";
import type { RankedName } from "../variant-tiers.js";
import type { ResolvedVariant, VariantWrapper } from "../wrappers.js";
import {
	atRuleParts,
	atRuleWrapper,
	authoredSelector,
	isBareAtRule,
	relationalWrapper,
	stateWrapper,
} from "../wrappers.js";
import {
	bracketSelectorText,
	hasNestingSelector,
	holdsPseudoElement,
} from "../../vocabulary/selector-text.js";
import { fillTemplate, subjectAsUniversal } from "../selectors.js";
import { isBracketed, splitClassTopLevel } from "../../vocabulary/grammar.js";
import { INTEGER_RE } from "../../vocabulary/value-types.js";
import { CC_SLASH } from "../../chars.js";
import { CSS_WHITESPACE_CHARS, trimCSSWhitespace } from "../../css/whitespace.js";

/** Resolve a variant nested inside another, e.g. the `data-[…]` of `group-data-[…]`. */
export type InnerResolver = (variant: string) => ResolvedVariant | null;

/**
 * A family of variants spelled as a prefix plus something a table cannot
 * enumerate — a selector, an attribute, an `An+B`, another variant.
 */
export interface PrefixFamily {
	readonly prefix: string;
	/** The accepted forms, as editor completions describe the family. */
	readonly pattern: string;
	/**
	 * Resolve the name after the prefix, or null when it is no variant of this
	 * family. The name may still be a project's `@custom`: `@custom not-touch` is
	 * a legal variant. What it returns carries the variant's order, so the family
	 * places each variant where it resolves it.
	 */
	resolve(rest: string, inner: InnerResolver): ResolvedVariant | null;
}

/**
 * Where a compounding family's variants sort: all at its prefix's one place in
 * `VARIANT_TIERS`, or in one of the relational blocks, each by the order of the
 * variant it compounds.
 */
type CompoundRank = { readonly ranked: RankedName } | { readonly block: RelationalBlock };

/**
 * The two forms a compounding prefix takes, each the wrapper it writes, what
 * else it can make of a variant, and where the family sorts what it wraps.
 */
interface CompoundForms {
	/** `prefix-[selector]`, the selector judged as selector text. */
	bracket(selector: string): VariantWrapper;
	/** `prefix-<variant>`, for a variant that is a state. */
	nested(state: string): VariantWrapper;
	/** What a nested variant with no state can still mean. */
	otherwise?(nested: ResolvedVariant): VariantWrapper | null;
	readonly rank: CompoundRank;
}

/**
 * The order of a variant of a compounding family: its prefix's place, or its
 * block followed by the order of the variant it compounds — `inner`, or none for a
 * bracket, whose selector has no order of its own and sorts with the unknowns.
 */
function compoundOrder(rank: CompoundRank, inner: VariantOrder | null): VariantOrder {
	return "ranked" in rank
		? rankedOrder(rank.ranked)
		: relationalOrder(rank.block, inner ?? UNKNOWN_VARIANT_ORDER);
}

/**
 * The rest of a compounding prefix's name — `group-`, `peer-`, `in-`, `has-`,
 * `not-` — resolved. Each takes either a bracketed selector or any variant
 * that is a state ({@link VariantWrapper.state}), which is what makes
 * `group-data-[state=open]:` and `peer-has-[:checked]:` work: the inner segment
 * is not a second grammar to maintain, it is the same one.
 *
 * A pseudo-element is no state of an element, in either form. `:not(::before)`,
 * `:has(::before)` and `.group::before .x` are selectors a browser refuses, and
 * `:where(::before)` and `:is(::before)` parse to an empty list that matches
 * nothing, so the rule would do nothing and say nothing. Tailwind 4.3.3 refuses
 * every one too.
 */
function resolveCompound(
	rest: string,
	inner: InnerResolver,
	forms: CompoundForms,
): ResolvedVariant | null {
	if (isBracketed(rest)) {
		const selector = bracketSelectorText(rest);
		if (selector === null || holdsPseudoElement(selector)) return null;
		return { wrapper: forms.bracket(selector), order: compoundOrder(forms.rank, null) };
	}
	const nested = inner(rest);
	if (nested === null) return null;
	let wrapper: VariantWrapper | null;
	if (nested.wrapper.kind === "state") {
		const { state } = nested.wrapper;
		wrapper = holdsPseudoElement(state) ? null : forms.nested(state);
	} else {
		wrapper = forms.otherwise === undefined ? null : forms.otherwise(nested);
	}
	return wrapper === null ? null : { wrapper, order: compoundOrder(forms.rank, nested.order) };
}

/** A compounding prefix whose forms do not depend on the name. */
function compound(prefix: string, pattern: string, forms: CompoundForms): PrefixFamily {
	return { prefix, pattern, resolve: (rest, inner) => resolveCompound(rest, inner, forms) };
}

/**
 * Split `hover/item` into the state (`hover`) and the marker's name (`item`).
 *
 * Named groups exist so nested markup can address the group it means:
 * `group-hover/item:` matches an ancestor carrying `group/item`, not just any
 * `.group`. The slash is the last one that is selector syntax — outside
 * brackets, parentheses and quotes — so an arbitrary value containing one
 * (`group-[&[href^="/"]]`) is left intact.
 *
 * `name: undefined` means the text after the slash is not a usable name, which
 * is an error rather than a reason to fall through — silently ignoring the name
 * would style every group on the page.
 */
function splitRelationalName(rest: string): { state: string; name: string | null | undefined } {
	const pieces = splitClassTopLevel(rest, (code) => code === CC_SLASH, "always");
	if (pieces.length === 1) return { state: rest, name: null };
	const name = pieces[pieces.length - 1];
	const state = rest.slice(0, rest.length - name.length - 1);
	return { state, name: RELATIONAL_NAME_RE.test(name) ? name : undefined };
}

/**
 * A selector on a `group-`/`peer-` marker, and the state it tests there: null,
 * or empty, when it tests no one state of the marker.
 */
interface MarkerTest {
	readonly selector: string;
	readonly tested: string | null;
}

/**
 * A relational bracket's selector put on its marker.
 *
 * `&` inside the bracket is the MARKER — the element the selector describes —
 * not the element being styled. It is substituted here rather than left to
 * `applyVariantWrappers`, which writes the accumulated base selector there and
 * would turn `group-[&.foo]:flex` into `.group:is(.group-\[…\]\:flex.foo) …`, a
 * selector matching an element that is its own ancestor. The combinator keeps
 * its own `&`, which is the one that should become the base. An `&` in a quoted
 * string is text, so a bracket holding only that one is tested on the marker
 * like any other: `:is(…)`.
 *
 * A bracket that opens with its `&` tests the marker itself, in the state the
 * rest of the bracket spells.
 */
function markerBracket(selector: string, marker: string): MarkerTest {
	if (!hasNestingSelector(selector)) {
		return { selector: `${marker}:is(${selector})`, tested: `:is(${selector})` };
	}
	return {
		selector: fillTemplate(selector, marker),
		tested: selector.startsWith("&") ? fillTemplate(selector.slice(1), marker) : null,
	};
}

/**
 * `group-`/`peer-`: the element is styled when a marker is in a state — an
 * ancestor `.group`, a preceding sibling `.peer` — so the selector is the marker,
 * the state, and the combinator back to the element.
 */
function relational(kind: "group" | "peer", combinator: string, pattern: string): PrefixFamily {
	return {
		prefix: `${kind}-`,
		pattern,
		resolve(rest, inner) {
			const { state, name } = splitRelationalName(rest);
			if (name === undefined) return null;
			const marker = `.${escapeSelector(name === null ? kind : `${kind}/${name}`)}`;
			// The marker in a state, where the selector is one: the state is known
			// where the selector is built, so it is passed rather than read back.
			const anchored = ({ selector, tested }: MarkerTest): VariantWrapper =>
				relationalWrapper(
					`${selector}${combinator}`,
					tested === null || tested === "" ? null : { kind, name, state: tested },
				);
			return resolveCompound(state, inner, {
				bracket: (selector) => anchored(markerBracket(selector, marker)),
				nested: (tested) => anchored({ selector: `${marker}${tested}`, tested }),
				rank: { block: kind },
			});
		},
	};
}

/**
 * The attribute name of the boolean data-/aria- forms: a letter, then name
 * characters — the one set every textual reader shares, so `data-café:` is the
 * attribute `data-café` as the class scanner reads it.
 */
const ATTR_NAME_RE = new RegExp(String.raw`^\p{L}${CSS_NAME_CLASS}*$`, "u");

/** A bracket's `attr=value`: the attribute and its operator, then a bare value. */
const ATTR_MATCH_RE = new RegExp(
	`^([^=${CSS_WHITESPACE_CHARS}"']+[~|^$*]?=)([^${CSS_WHITESPACE_CHARS}"']+)$`,
);

/**
 * `level=2` as `level="2"`. A value that is already quoted, or a CSS identifier
 * (what an attribute selector takes unquoted), stays as written.
 */
function quoteAttributeValue(selector: string): string {
	const match = ATTR_MATCH_RE.exec(selector);
	if (match === null || isIdentifier(match[2])) return selector;
	return `${match[1]}"${match[2].replace(/\\/g, "\\\\")}"`;
}

/**
 * data-/aria- attribute variants: bracket form `prefix-[attr=val]` (a bracket
 * that is not selector text terminates — never falls through to the boolean
 * path) or the strict boolean `prefix-{attr}` form.
 *
 * An `&` in the bracket is part of the attribute value, so it is escaped rather
 * than left where the wrapper would read it as the element: no CSS parser reads
 * `[data-x=&]`. A value that is no CSS identifier, such as the `2` of
 * `data-[level=2]`, is quoted for the same reason: a browser drops
 * `[data-level=2]`, and the whole rule with it.
 */
function attribute(prefix: "data" | "aria", booleanValue: string, pattern: string): PrefixFamily {
	const order = rankedOrder(`${prefix}-`);
	return {
		prefix: `${prefix}-`,
		pattern,
		resolve(rest) {
			if (isBracketed(rest)) {
				const inner = bracketSelectorText(rest);
				if (inner === null) return null;
				const selector = quoteAttributeValue(fillTemplate(inner, "\\&"));
				return { wrapper: stateWrapper(`[${prefix}-${selector}]`), order };
			}
			if (!ATTR_NAME_RE.test(rest)) return null;
			return { wrapper: stateWrapper(`[${prefix}-${rest}${booleanValue}]`), order };
		},
	};
}

/**
 * The four `nth-` spellings, by what follows `nth-` — checked longest-first so
 * `nth-[…]` doesn't shadow `nth-of-type-[…]` — each with its pseudo-class and
 * its place: `VARIANT_TIERS` ranks each spelling's whole prefix
 * (`nth-of-type-`) on its own, in Tailwind's order of the four pseudo-classes.
 */
const NTH_VARIANTS: ReadonlyArray<readonly [infix: string, pseudo: string, order: VariantOrder]> = [
	["last-of-type-", "nth-last-of-type", rankedOrder("nth-last-of-type-")],
	["of-type-", "nth-of-type", rankedOrder("nth-of-type-")],
	["last-", "nth-last-child", rankedOrder("nth-last-")],
	["", "nth-child", rankedOrder("nth-")],
];

/** What `:nth-*()` takes, as a bracket writes it: `odd`, `even`, or an An+B expression. */
const NTH_EXPRESSION_RE = new RegExp(String.raw`^(odd|even|[-+\dn${CSS_WHITESPACE_CHARS}]+)$`, "i");

/**
 * `nth-[An+B]`, `nth-last-[…]`, `nth-of-type-[…]`, `nth-last-of-type-[…]`, and
 * the bare shorthand for a literal position: `nth-3`, `nth-of-type-2`.
 */
function resolveNth(rest: string): ResolvedVariant | null {
	for (const [infix, pseudo, order] of NTH_VARIANTS) {
		if (!rest.startsWith(infix)) continue;
		const arg = rest.slice(infix.length);
		if (isBracketed(arg)) {
			const expression = trimCSSWhitespace(arg.slice(1, -1));
			return NTH_EXPRESSION_RE.test(expression)
				? { wrapper: stateWrapper(`:${pseudo}(${expression})`), order }
				: null;
		}
		// Digits only — anything else is an An+B expression and belongs in
		// brackets, where it can be validated rather than guessed at.
		if (INTEGER_RE.test(arg)) {
			return { wrapper: stateWrapper(`:${pseudo}(${arg})`), order };
		}
	}
	return null;
}

/** `supports-[condition]`: an `@supports` around the rule. The condition is
 *  held to the same text policy as a selector: it lands in a prelude, where a
 *  `;` or a brace would end the rule just the same. */
function resolveSupports(rest: string): ResolvedVariant | null {
	if (!isBracketed(rest)) return null;
	const condition = bracketSelectorText(rest);
	if (condition === null) return null;
	const atRule = `@supports ${condition.startsWith("(") ? condition : `(${condition})`}`;
	return { wrapper: atRuleWrapper(atRule), order: rankedOrder("supports-") };
}

/**
 * Every prefix family, in the order editor completions list them. No prefix
 * here begins another, so at most one row answers a name and the order decides
 * nothing else.
 *
 * Where a family's variants sort is its prefix's place in `VARIANT_TIERS`
 * (cascade/variant-tiers.ts), not this list's order: every variant of `in-`,
 * `has-`, `aria-`, `data-`, the four `nth-` spellings and `supports-` takes the
 * one place its prefix holds, and `group-`, `peer-` and `not-` take the order
 * of what they compound (`relationalOrder`).
 */
export const PREFIX_FAMILIES: readonly PrefixFamily[] = [
	attribute("data", "", "data-{attr} or data-[attr=value] → [data-…]"),
	attribute("aria", '="true"', 'aria-{attr} → [aria-…="true"], or aria-[attr=value]'),
	relational("group", " &", "group-{pseudo} or group-[sel] → .group:… &"),
	relational("peer", " ~ &", "peer-{pseudo} or peer-[sel] → .peer:… ~ &"),
	// `in-`, `has-` and `not-` WRAP a selector rather than anchor on a marker, so
	// an `&` in their bracket is the universal selector ({@link
	// subjectAsUniversal}): `in-[.foo_&]` is `:where(.foo *) &`, and `has-[&_p]`
	// is `:has(* p)`, which is what a nested state gets from `*` too.
	compound("in-", "in-[sel] → :where(sel) &", {
		bracket: (selector) => authoredSelector(`:where(${subjectAsUniversal(selector)}) &`),
		nested: (state) => authoredSelector(`:where(*${state}) &`),
		rank: { ranked: "in-" },
	}),
	compound("has-", "has-[sel] → :has(sel)", {
		bracket: (selector) => stateWrapper(`:has(${subjectAsUniversal(selector)})`),
		nested: (state) => stateWrapper(`:has(${state})`),
		rank: { ranked: "has-" },
	}),
	// A `not-` that names no state falls through to `@custom`, and then to
	// RI-1004, rather than emitting an invalid pseudo-class like `:not(:hoover)`,
	// which would kill the whole rule.
	compound("not-", "not-{pseudo} or not-[sel] → :not(…)", {
		bracket: (selector) => stateWrapper(`:not(${subjectAsUniversal(selector)})`),
		nested: (state) => stateWrapper(`:not(${state})`),
		// `@media`/`@supports` carry their own negation, which is the only way to
		// say "not this condition" — a selector cannot.
		otherwise: ({ wrapper }) => {
			if (!isBareAtRule(wrapper)) return null;
			const { name, params } = atRuleParts(wrapper.atRule);
			if (params === "" || (name !== "media" && name !== "supports")) return null;
			return atRuleWrapper(`@${name} not ${params}`);
		},
		rank: { block: "not" },
	}),
	{
		prefix: "nth-",
		pattern: "nth-[An+B], nth-last-[…], nth-of-type-[…], nth-last-of-type-[…]",
		resolve: resolveNth,
	},
	{
		prefix: "supports-",
		pattern: "supports-[condition] → @supports (…)",
		resolve: resolveSupports,
	},
];
