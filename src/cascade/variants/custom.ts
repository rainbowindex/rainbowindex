/**
 * A `@custom` variant as a wrapper, or the reason it cannot be one: the length
 * a declaration may take, and the policy its selector and at-rule are held to.
 */

import { cssWords } from "../../css/whitespace.js";
import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import type { CustomVariant } from "../../theme/resolved-theme.js";
import {
	atRuleText,
	hasNestingSelector,
	isSelectorList,
	plainSelectorText,
	splitSelectorList,
} from "../../vocabulary/selector-text.js";
import {
	atRuleWrapper,
	authoredSelector,
	selectorUnderAtRule,
	type VariantWrapper,
} from "../wrappers.js";

/**
 * Maximum length of a `@custom` variant, at-rule included — the limit
 * docs/theming.md states and RI-1016 reports.
 *
 * Longer than the arbitrary-variant cap on purpose. That cap exists because a
 * scanned bracket is anyone's text, repeated in every rule that uses it; a
 * `@custom` selector is the project's own, written once and deliberately, and a
 * list of states under one name is exactly what the directive is for. The
 * length check that reports a `@custom` variant (RI-1016) and the selector
 * policy that judges its text both hold it to this one cap, so a declaration
 * the first accepts is never dropped by the second — silently, with every use
 * of it reported as an unknown variant.
 */
const MAX_CUSTOM_VARIANT_LENGTH = 2_000;

/**
 * Where a declaration is judged. `problem` is the diagnostic the directive earns,
 * reported once, where the variant is declared (directives/custom.ts).
 *
 * A variant may state both an at-rule and a selector: `@media (any-hover:
 * hover) { &:hover { … } }` is one variant, and one wrapper holds the pair.
 *
 * The selector and the at-rule are held to the policy every bracket is
 * (vocabulary/selector-text.ts), as written: nothing is decoded, because a
 * declaration is CSS the author wrote. An at-rule is one of the four that can
 * wrap a rule (`@media`, `@supports`, `@container`, `@layer`); anything else is a
 * statement, and emitting one around a rule is an injection. A part of a selector
 * list with no `&` follows the element, so a list has to say where the rule goes
 * in each part: the suffix lands on the first part alone, and `(.a, .b)` would
 * style every `.b` on the page.
 *
 * Under an at-rule the selector is a template, never a state: a condition no
 * selector can hold does not compound.
 */
export function compileCustomVariant(
	variant: CustomVariant,
): { readonly wrapper: VariantWrapper } | { readonly problem: Diagnostic } {
	const { name } = variant;
	const stated = variant.selector ?? "";
	const statedAtRule = variant.kind === "at-rule" ? variant.atRule : undefined;
	const length = stated.length + (statedAtRule?.length ?? 0);
	if (length > MAX_CUSTOM_VARIANT_LENGTH) {
		return {
			problem: diagnostic(
				"RI-1016",
				`@custom "${name}" selector exceeds ${MAX_CUSTOM_VARIANT_LENGTH} characters (${length}). Shorten it. The variant was skipped.`,
			),
		};
	}
	const unsafeAtRule = (text: string) => ({
		problem: diagnostic(
			"RI-1052",
			`@custom "${name}" wraps its rule in \`${cssWords(text)[0]}\`, which can't hold one. Use @media, @supports, @container or @layer. The variant was skipped.`,
		),
	});
	const unusable = (what: "selector" | "at-rule") => ({
		problem: diagnostic(
			"RI-1052",
			`@custom "${name}" has ${what === "selector" ? "a selector" : "an at-rule"} that can't wrap a rule: it holds \`{\`, \`}\` or \`;\`, or leaves a parenthesis, a bracket or a quote open. The variant was skipped.`,
		),
	});
	// An empty selector is allowed beside an at-rule, so it is told apart from one
	// the policy refuses.
	const selector = stated === "" ? "" : plainSelectorText(stated, MAX_CUSTOM_VARIANT_LENGTH);
	if (selector === null) return unusable("selector");
	const prelude =
		statedAtRule === undefined
			? undefined
			: plainSelectorText(statedAtRule, MAX_CUSTOM_VARIANT_LENGTH);
	if (prelude === null) return unusable("at-rule");
	if (prelude !== undefined && atRuleText(prelude) === null) return unsafeAtRule(prelude);
	if (prelude === undefined && selector === "") {
		return {
			problem: diagnostic("RI-1052", `@custom "${name}" has no selector. The variant was skipped.`),
		};
	}
	if (isSelectorList(selector) && !splitSelectorList(selector).every(hasNestingSelector)) {
		return {
			problem: diagnostic(
				"RI-1052",
				`@custom "${name}" has a selector list with a part that holds no \`&\`, so the rule would land on that part's elements on their own. Write \`&\` in every part, as \`(&.a, &.b)\`, or wrap the list, as \`(:is(.a, .b))\`. The variant was skipped.`,
			),
		};
	}

	if (prelude === undefined) return { wrapper: authoredSelector(selector) };
	if (selector === "") return { wrapper: atRuleWrapper(prelude) };
	return { wrapper: selectorUnderAtRule(selector, prelude) };
}
