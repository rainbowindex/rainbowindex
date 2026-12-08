/** The class spellings that ask the resolver what a root's family answers. */

/**
 * Probe spellings for the question "do the built-ins own a value-taking family
 * at this root?" — asked of the resolver rather than kept in a table, the way
 * RI-1124 asks who won a scale name, so a family that gains a keyword cannot
 * make a list of its own drift. Between them they cover the value spaces a
 * family can have: a scale number, the three common keywords, an arbitrary
 * length and an arbitrary colour.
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
