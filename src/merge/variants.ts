/**
 * Variant canonicalization for `ri()`'s claim keys — browser-safe.
 *
 * `sm:hover:` and `hover:sm:` target the same declarations, so they must claim
 * the same namespace; `*:hover:` and `hover:*:` do not, so they must not. What
 * decides is whether a variant moves the rule off the element the class is
 * written on. A built-in or arbitrary variant answers that from its text alone,
 * here; a `@custom` one answers it from the theme, whose snapshot names the
 * ones that move the rule (merge/snapshot.ts, `movingVariants`), since the merge
 * has no selector engine to compile one with.
 */

import { PSEUDO_ELEMENT_VARIANT_NAMES } from "../vocabulary/pseudo-elements.js";
import { readArbitraryVariant, stylesSubject } from "../vocabulary/selector-text.js";
import { isBracketed } from "../vocabulary/grammar.js";

/**
 * Variants whose place in a stack changes what the class styles. `*` and `**`
 * move the rule onto children, and a pseudo-element onto a part of the
 * element: `*:hover:` styles a hovered child, `hover:*:` a child of a hovered
 * element. Every other named variant is a media condition or a test on the
 * same element, and those commute. The pseudo-element names are the
 * vocabulary's, which the engine builds its rows from as well, and
 * `__tests__/merge/variants.test.ts` holds every fixed variant the cascade
 * resolves off the element to this set, so the two cannot drift.
 */
const ORDER_SENSITIVE_VARIANTS: ReadonlySet<string> = new Set([
	"*",
	"**",
	...PSEUDO_ELEMENT_VARIANT_NAMES,
]);

/**
 * Whether an arbitrary `[…]` variant leaves the rule on the element the class
 * is written on — read off the answer the cascade resolves it to, from the
 * same reader (vocabulary/selector-text.ts, `readArbitraryVariant`): the text
 * decoded and judged as selector text, then
 *
 *   `[@media(…)]`  an at-rule, which wraps the rule and never moves it;
 *   `[&:hover]`    the author's own `&`, which stays on the element when every
 *                  branch's last compound holds it, with no pseudo-element
 *                  after it — `[.dark_&]` does, `[&_p]` and `[&::before]` do not;
 *   `[>div]`       a leading combinator, `& >div`: a different element;
 *   `[.active]`    anything else, `&:is(.active)`: the element itself.
 *
 * Text the cascade refuses resolves to no rule at all, and keeps its place.
 *
 * Not every `[…]` is order-sensitive: `hover:[.active]:p-4` and
 * `[.active]:hover:p-2` style the same element at the same specificity, so they
 * have to collide, or the class written first decides.
 */
function arbitraryVariantStaysOnElement(variant: string): boolean {
	const read = isBracketed(variant) ? readArbitraryVariant(variant) : null;
	if (read === null) return false;
	return "atRule" in read || stylesSubject(read.selector);
}

function isOrderSensitiveVariant(variant: string, moving: ReadonlySet<string>): boolean {
	if (variant.startsWith("[")) return !arbitraryVariantStaysOnElement(variant);
	return ORDER_SENSITIVE_VARIANTS.has(variant) || moving.has(variant);
}

/**
 * A class's variants, as `classParts` (vocabulary/class-parts.ts) cuts them, as
 * the claim namespace they stand for. An order-sensitive variant stays where it
 * was written and only the runs between them sort, so `[&>p]:[&_a]:` and
 * `[&_a]:[&>p]:` keep separate namespaces, while `hover:[.active]:` and
 * `[.active]:hover:` — same element, same specificity — share one. `moving`
 * names the theme's `@custom` variants that keep their place as well. Output
 * text keeps the original spelling — only the claim key is normalized.
 */
export function canonicalVariants(
	variants: readonly string[],
	moving: ReadonlySet<string>,
): string {
	if (variants.length === 0) return "";
	if (variants.length === 1) return `${variants[0]}:`;
	const canonical: string[] = [];
	let run: string[] = [];
	for (const variant of variants) {
		if (!isOrderSensitiveVariant(variant, moving)) {
			run.push(variant);
			continue;
		}
		canonical.push(...run.sort(), variant);
		run = [];
	}
	canonical.push(...run.sort());
	return `${canonical.join(":")}:`;
}
