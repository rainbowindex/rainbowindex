/** The class spellings that ask the resolver what a root's family answers. */

/**
 * Probe spellings for the question "do the built-ins own a value-taking family
 * at this root?" — asked of the resolver rather than kept in a table, the way
 * RI-1124 asks who won a scale name, so a generator that gains a keyword cannot
 * make a fourth list drift. Between them they cover the value spaces a family
 * can have: a scale number, the three common keywords, an arbitrary length and
 * an arbitrary colour.
 *
 * Asked by the claim registration, which has to know whether a built-in rule
 * stands under a nested-only `@utility <root>-*` (engine/custom-claims.ts),
 * by RI-1032, which has to know whether a functional root took a family the
 * built-ins owned (directives/shadow-checks.ts), and by the claim generator
 * (scripts/generate-claims.mjs).
 */
export const FAMILY_PROBE_VALUES = ["4", "none", "auto", "full", "[1px]", "[red]"] as const;

/**
 * The class spellings a custom `@utility` owns, for a question that can only be
 * asked of a class: its own name for a static, and one probe per value space for
 * a functional root, which owns no exact name of its own.
 */
export function customUtilitySpellings(name: string, functional: boolean): string[] {
	return functional ? FAMILY_PROBE_VALUES.map((value) => `${name}-${value}`) : [name];
}
