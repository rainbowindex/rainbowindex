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

import {
	PSEUDO_ELEMENT_VARIANT_NAMES,
	RETARGETING_VARIANT_NAMES,
} from "../vocabulary/pseudo-elements.js";
import { keepsElement, readArbitraryVariant } from "../vocabulary/selector-text.js";
import { arbitraryOpener, isBracketed } from "../vocabulary/grammar.js";
import type { NameQuery } from "./snapshot.js";

/**
 * Variants whose place in a stack changes what the class styles. `*` and `**`
 * move the rule onto children, and a pseudo-element onto a part of the
 * element: `*:hover:` styles a hovered child, `hover:*:` a child of a hovered
 * element. Every other named variant is a media condition or a test on the
 * same element, and those commute. Both lists are the vocabulary's, which the
 * engine keys its rows by as well.
 */
const ORDER_SENSITIVE_VARIANTS: ReadonlySet<string> = new Set([
	...RETARGETING_VARIANT_NAMES,
	...PSEUDO_ELEMENT_VARIANT_NAMES,
]);

/**
 * Whether a variant keeps its place in a stack: a fixed name that moves the
 * rule, a theme's `@custom` one that does (`moving`), or an arbitrary `[…]`
 * whose rule leaves the element. The bracket is read as the cascade reads it
 * (vocabulary/selector-text.ts, `readArbitraryVariant`), and answered as the
 * cascade answers its wrapper (`keepsElement`): `[@media(…)]` wraps the rule
 * and never moves it; `[.dark_&]` and `[.active]` keep the element; `[&_p]`,
 * `[>div]` and `[&::before]` style another one.
 *
 * Not every `[…]` is order-sensitive: `hover:[.active]:p-4` and
 * `[.active]:hover:p-2` style the same element at the same specificity, so they
 * have to collide, or the class written first decides.
 */
function isOrderSensitiveVariant(variant: string, moving: NameQuery): boolean {
	if (arbitraryOpener(variant) !== "[")
		return ORDER_SENSITIVE_VARIANTS.has(variant) || moving.has(variant);
	// A bracket the cascade cannot read — not one whole `[…]`, or text it
	// refuses — resolves to no rule at all, and keeps its place.
	const read = isBracketed(variant) ? readArbitraryVariant(variant) : null;
	return read === null || !keepsElement(read);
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
export function canonicalVariants(variants: readonly string[], moving: NameQuery): string {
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
