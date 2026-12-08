/**
 * The fixed variants that put the rule on something other than the element: a
 * part of it (the pseudo-elements) or other elements (the retargeting
 * variants).
 *
 * After one, every later part of a variant stack applies to what it selects,
 * so its place in the stack changes what the class styles: `before:hover:`
 * and `hover:before:` are two classes, and so are `*:hover:` and `hover:*:`.
 * Two layers read that fact and neither may read the other: the engine builds
 * its rows for these names, and `ri()` keeps each in its place when it
 * canonicalizes a stack, in a bundle that ships to the browser without the
 * engine. Spelled once here, below both. The order is the order the engine
 * lists the variants in.
 */

/** The pseudo-element variants: the engine keys its rows by them, so a name added without a selector is a type error. */
export const PSEUDO_ELEMENT_VARIANT_NAMES = Object.freeze([
	"before",
	"after",
	"placeholder",
	"file",
	"marker",
	"selection",
	"first-line",
	"first-letter",
	"backdrop",
	"details-content",
] as const);

/** One of the {@link PSEUDO_ELEMENT_VARIANT_NAMES}. */
export type PseudoElementVariantName = (typeof PSEUDO_ELEMENT_VARIANT_NAMES)[number];

/** The variants that put the rule on other elements: `*` on the children, `**` on every descendant. */
export const RETARGETING_VARIANT_NAMES = Object.freeze(["*", "**"] as const);

/** One of the {@link RETARGETING_VARIANT_NAMES}. */
export type RetargetingVariantName = (typeof RETARGETING_VARIANT_NAMES)[number];
