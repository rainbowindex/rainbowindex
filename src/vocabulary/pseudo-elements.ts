/**
 * The variants that select a part of the element rather than a state of it.
 *
 * After one, every later part of a variant stack applies to the pseudo-element,
 * so its place in the stack changes what the class styles: `before:hover:`
 * and `hover:before:` are two classes. Two layers read that fact and neither
 * may read the other — the engine builds its pseudo-element rows from this
 * list (cascade/variants/fixed.ts), and `ri()` keeps a pseudo-element in its
 * place when it canonicalizes a stack (merge/variants.ts), in a bundle that
 * ships to the browser without the engine. Spelled once here, below both, so
 * a name added without a selector is a type error rather than a drift. The
 * order is the order the engine lists the variants in.
 */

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
