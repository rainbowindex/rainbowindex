/**
 * Which of a project's `@utility` names answers a class: the one matcher the
 * engine (utilities/custom-index.ts) and `ri()` (merge/resolve.ts) both read,
 * so the two cannot answer a class differently. It reads names only — the
 * engine's index of the theme's utilities and the snapshot's claim tables are
 * both {@link CustomNames} — and so ships to the browser with the merge.
 *
 * The order is the engine's:
 *
 * - **Spellings.** A negated class is read under two spellings, the literal
 *   one first: a project can write the sign into the name it declares, and
 *   `@utility -mt-4` then names the class `-mt-4` itself. That name is not a
 *   negation of anything, so the sign table does not speak for it. Only when
 *   nothing declares it is the unsigned name asked, and only where the sign
 *   table lets the root negate ({@link acceptsNegative}) — which is how
 *   `@utility inset-auto` answers `-inset-auto`, while `@utility flex` leaves
 *   `-flex` no class.
 * - **Per spelling**, an exact static name wins over a functional root, the
 *   longest root wins among the roots, and a negated or bare class (one the
 *   parser kept whole, `flex-row`) never matches a root. A root matches a
 *   name that extends it by a `-` and a suffix that can be written into a rule
 *   ({@link functionalValue}); the longest root that the name extends is the
 *   answer, so a suffix it refuses is no match at all, not a reason to try a
 *   shorter root.
 * - **The modifier, second.** A name nothing answers is tried again without
 *   its `/modifier`, so a class can carry one past the utility's own name:
 *   `text-shadow-lg/50` is the preset's `text-shadow-lg` at 50% alpha. It runs
 *   second because a root's suffix is whatever the class wrote, slash and all
 *   — `@utility ratio-*` answering `ratio-16/9` is a ratio, not a modifier.
 */

import { CC_HYPHEN } from "../chars.js";
import { splitModifier } from "./grammar.js";
import { acceptsNegative } from "./roots.js";
import { bracketText, ruleText } from "./rule-text.js";

/**
 * A project's `@utility` names, with what each holds: its static names, and
 * its functional roots (the name before `-*`) longest first.
 */
export interface CustomNames<Static, Functional> {
	/** The static utility named exactly `name`, if any. */
	staticNamed(name: string): Static | undefined;
	/** Every functional root with what it holds, longest root first. */
	readonly roots: readonly (readonly [root: string, entry: Functional])[];
}

/** What one spelling matches: a static utility, or a functional root. */
type SpellingMatch<Static, Functional> =
	| { readonly kind: "static"; readonly entry: Static }
	| {
			readonly kind: "functional";
			readonly entry: Functional;
			/** The text the body substitutes for `var(--value)`. */
			readonly substitution: string;
	  };

/** A name a project's `@utility` answers: which one, under which spelling, and the `/modifier` past it. */
export type CustomNameMatch<Static, Functional> = SpellingMatch<Static, Functional> & {
	/** The spelling that matched, sign included: `-mt-4` for `@utility -mt-4`. */
	readonly spelling: string;
	/** The `/modifier` the class carried past the utility's own name. */
	readonly modifier: string | null;
};

/** How a class asks: signed, and whether the parser kept it whole. */
export interface CustomNameQuery {
	readonly negative: boolean;
	/** A class the parser kept whole (`flex-row`), which no functional root may swallow. */
	readonly bare: boolean;
}

/**
 * The text a functional utility substitutes for `var(--value)`, or null when it
 * cannot be written into a rule. `[2px_4px]` decodes to `2px 4px`, and a bracket
 * has that one answer; a bare `4` is used as written, held to the same refusal.
 */
function functionalValue(suffix: string): string | null {
	if (suffix[0] === "[") return bracketText(suffix);
	return ruleText(suffix, "suffix").text;
}

/** The project utility that answers `name` (unsigned), in the order the module's account gives, or null. */
export function matchCustomName<Static, Functional>(
	name: string,
	{ negative, bare }: CustomNameQuery,
	names: CustomNames<Static, Functional>,
): CustomNameMatch<Static, Functional> | null {
	const spellings = !negative ? [name] : acceptsNegative(name) ? [`-${name}`, name] : [`-${name}`];
	for (const spelling of spellings) {
		const direct = matchSpelling(spelling, negative || bare, names);
		if (direct !== null) return { ...direct, spelling, modifier: null };
	}
	for (const spelling of spellings) {
		const { base, modifier } = splitModifier(spelling);
		if (modifier === null) continue;
		const match = matchSpelling(base, negative || bare, names);
		if (match !== null) return { ...match, spelling: base, modifier };
	}
	return null;
}

/** {@link matchCustomName} for one spelling: its static, else (unless `staticOnly`) its longest root. */
function matchSpelling<Static, Functional>(
	name: string,
	staticOnly: boolean,
	names: CustomNames<Static, Functional>,
): SpellingMatch<Static, Functional> | null {
	const exact = names.staticNamed(name);
	if (exact !== undefined) return { kind: "static", entry: exact };
	if (staticOnly) return null;
	for (const [root, entry] of names.roots) {
		if (name.length <= root.length + 1) continue;
		if (!name.startsWith(root) || name.charCodeAt(root.length) !== CC_HYPHEN) continue;
		const substitution = functionalValue(name.slice(root.length + 1));
		return substitution === null ? null : { kind: "functional", entry, substitution };
	}
	return null;
}
