/**
 * The custom `@utility` index: which utility answers a parsed class, and the
 * parsed tree of its body.
 *
 * It reads the css and directives layers for the body grammar and the parser
 * for the classes a body applies, and nothing of the dispatch (index.ts) or
 * the engine. What a body's `@apply` statements expand to is the cascade
 * layer's business (cascade/custom-body.ts), which reads the tree built here —
 * with each applied class parsed once, here, so the cascade never reads the
 * parser.
 */

import { CC_AT, CC_HYPHEN } from "../chars.js";
import { parseDeclaration, parseRuleBody, type RuleBodyNode } from "../css/rule-body.js";
import { applyClassLists } from "../directives/apply-statement.js";
import { weakMemo } from "../memo.js";
import type { CustomUtility, ResolvedTheme } from "../theme/resolved-theme.js";
import { DISCARD } from "../report.js";
import { bracketText, foldConfusables, refusalOf } from "../vocabulary/rule-text.js";
import { splitModifier } from "../vocabulary/grammar.js";
import { acceptsNegative } from "../vocabulary/roots.js";
import type { CustomUtilityBodyNode, CustomUtilityStatement } from "./result.js";
import { parseUtility, type UtilityRequest } from "./parser.js";
import type { ParsedUtility } from "./result.js";

/**
 * Statics keyed by exact name, functional roots in longest-first order so
 * `@utility tab-size-*` answers `tab-size-4` even when `@utility tab-*` also
 * exists. The two live in separate tables because `@utility glow` and
 * `@utility glow-*` share the name `glow` and must both stay reachable.
 */
interface CustomUtilityIndex {
	statics: Map<string, CustomUtility>;
	functional: CustomUtility[];
}

const getCustomUtilityIndex = weakMemo((theme: ResolvedTheme): CustomUtilityIndex => {
	const statics = new Map<string, CustomUtility>();
	const functional = new Map<string, CustomUtility>();
	for (const cu of theme.customUtilities) {
		// The entries are stored as they are, not cloned: the resolver freezes
		// the theme's list of them, though not each entry, and nothing writes to
		// an entry once the theme is resolved. A redefined name replaces the
		// earlier one in both tables — last declaration wins.
		(cu.functional ? functional : statics).set(cu.name, cu);
	}
	return {
		statics,
		functional: [...functional.values()].sort((a, b) => b.name.length - a.name.length),
	};
});

/** The text a functional utility substitutes for `var(--value)`, or null when it
 *  cannot be written into a rule. `[2px_4px]` decodes to `2px 4px`, and a bracket
 *  has that one answer; a bare `4` is used as written, held to the same refusal. */
function functionalValue(suffix: string): string | null {
	if (suffix[0] === "[") return bracketText(suffix);
	return refusalOf(foldConfusables(suffix)) === null ? suffix : null;
}

/** A custom utility that answers a parsed class, plus the text its body
 *  substitutes for `var(--value)` (null for a static utility) and the
 *  `/modifier` the class carried past the utility's own name (null for none). */
export interface CustomUtilityMatch {
	cu: CustomUtility;
	substitution: string | null;
	modifier: string | null;
}

/**
 * Resolve a parsed class to the custom utility that owns it.
 *
 * A static utility matches its exact name only: the bare name when the class
 * carries no value (`card`), or the reconstructed `utility-value` when it does
 * (`pg-mg` parsed as utility="pg" value="mg"). Matching the bare name while a
 * value is present would let a static custom utility named `min-h` swallow
 * `min-h-<value>` classes that belong to the built-in `min-h-*` family.
 *
 * A functional utility (`@utility glow-*`) matches any class that extends its
 * root by a `-` and a suffix. An exact static name wins over a functional
 * match, the longest functional root wins among themselves, and a negated
 * class never matches a functional root.
 *
 * A negated class is read under two spellings, the literal one first: a project
 * can write the sign into the name it declares, and `@utility -mt-4` then names
 * the class `-mt-4` itself, as Tailwind reads it too. That name is not a
 * negation of anything, so the sign table does not speak for it: `@utility
 * -zork` answers `-zork`. Only when nothing declares it is the unsigned name
 * asked, and only where the sign table lets the root negate
 * (vocabulary/roots.ts, `acceptsNegative`) — which is how `@utility inset-auto`
 * answers `-inset-auto`, while `@utility flex` leaves `-flex` no class.
 *
 * A name nothing answers is tried again without its `/modifier`, so a class can
 * carry one past the utility's own name: `text-shadow-lg/50` is the preset's
 * `text-shadow-lg` at 50% alpha. The retry runs *second* because a functional
 * root's suffix is whatever the class wrote, slash and all — `@utility ratio-*`
 * answering `ratio-16/9` is a ratio, not a modifier. What the modifier means,
 * once one is found, is the resolver's answer (utilities/custom.ts), not this one's.
 */
export function matchCustomUtility(
	{ name: full, value, negative }: UtilityRequest,
	theme: ResolvedTheme,
): CustomUtilityMatch | null {
	const spellings = !negative ? [full] : acceptsNegative(full) ? [`-${full}`, full] : [`-${full}`];
	for (const spelling of spellings) {
		const direct = matchName(spelling, value === null, negative, theme);
		if (direct) return direct;
	}
	for (const spelling of spellings) {
		const { base, modifier } = splitModifier(spelling);
		if (modifier === null) continue;
		const match = matchName(base, value === null, negative, theme);
		if (match !== null) return { ...match, modifier };
	}
	return null;
}

/** {@link matchCustomUtility} for one spelling of the name. `bare` is a class
 *  the parser kept whole (`flex-row`), which no functional root may swallow. */
function matchName(
	full: string,
	bare: boolean,
	negative: boolean,
	theme: ResolvedTheme,
): CustomUtilityMatch | null {
	const index = getCustomUtilityIndex(theme);

	const exact = index.statics.get(full);
	if (exact) return { cu: exact, substitution: null, modifier: null };

	if (negative || bare) return null;
	for (const cu of index.functional) {
		if (full.length <= cu.name.length + 1) continue;
		if (!full.startsWith(cu.name) || full.charCodeAt(cu.name.length) !== CC_HYPHEN) continue;
		const substitution = functionalValue(full.slice(cu.name.length + 1));
		return substitution === null ? null : { cu, substitution, modifier: null };
	}
	return null;
}

/** A parsed custom-utility body: its root level, and whether any level applies a class. */
export interface CustomUtilityBody extends CustomUtilityBodyNode {
	/** Whether some level holds an `@apply` — whether expanding the body can reach
	 *  another utility, which is what its `@apply` path guards. */
	readonly applies: boolean;
}

/**
 * Parse a custom utility body into a rule tree: top-level statements plus
 * nested blocks (selectors or at-rules) with their own statements, recursively.
 * `@apply`/`@a` classes are collected per level, in place among the
 * declarations, so expansion lands in the block and at the position that
 * declared them. Comments were already stripped at directive-parse time.
 *
 * The grammar is css/rule-body.ts's. What is this file's is what a statement
 * means here: an `@apply` is a class list, and another at-statement is skipped.
 */
function parseCustomUtilityBody(body: string): CustomUtilityBody {
	let applies = false;
	const read = (node: RuleBodyNode): CustomUtilityBodyNode => {
		const statements: CustomUtilityStatement[] = [];
		for (const statement of node.statements) {
			if (statement.charCodeAt(0) === CC_AT) {
				// Discarded: the parsed body is cached per utility, so a warning
				// pushed here would be pushed on the first build and no other.
				for (const classes of applyClassLists(statement, DISCARD)) {
					const parsed = Object.freeze(classes.map((cls) => frozenClass(parseUtility(cls))));
					statements.push(Object.freeze({ kind: "apply", classes: parsed }));
					applies = true;
				}
				continue;
			}
			const declaration = parseDeclaration(statement);
			if (declaration !== null) {
				statements.push(
					Object.freeze({ kind: "declaration", declaration: Object.freeze(declaration) }),
				);
			}
		}
		return Object.freeze({
			selector: node.prelude,
			statements: Object.freeze(statements),
			nested: Object.freeze(node.blocks.map(read)),
		});
	};
	const root = read(parseRuleBody(body));
	return Object.freeze({ ...root, applies });
}

/** A class a body applies, frozen with what it holds, as the tree it sits in is. */
function frozenClass(parsed: ParsedUtility): ParsedUtility {
	Object.freeze(parsed.variants);
	if (parsed.parts !== null) Object.freeze(parsed.parts);
	if (parsed.arbitraryProperty !== null) Object.freeze(parsed.arbitraryProperty);
	return Object.freeze(parsed);
}

/**
 * The parsed body of a custom utility, one tree per utility (memo.ts). The
 * parse is pure per body, and nothing writes to a CustomUtility once its theme
 * is resolved, so `card` / `hover:card` / `md:card` and the per-pass root-info
 * extraction share one tree within a compile, and the tree lives exactly as
 * long as its theme does. The tree is deep-frozen as it is built — every
 * level, statement, declaration and applied class — so a reader may hand out
 * anything it holds, and a caller that writes to one throws instead of
 * changing every later resolution of the body.
 */
export const parsedBody: (cu: CustomUtility) => CustomUtilityBody = weakMemo((cu) =>
	parseCustomUtilityBody(cu.body),
);
