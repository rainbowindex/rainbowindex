/**
 * What an editor shows for a variant: a completion's detail, a hover. Each
 * concrete entry is read off the wrapper its resolution writes, so the listing
 * says what the theme's dark strategy and a block-form `@custom` decide.
 */

import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import { customVariantNames, resolveVariant } from "../variants.js";
import type { VariantWrapper } from "../wrappers.js";
import { PREFIX_FAMILIES } from "./families.js";
import { FIXED_VARIANTS } from "./fixed.js";
import { WIDTH_RANGES } from "../width.js";

export type VariantKind =
	| "pseudo-class"
	| "pseudo-element"
	| "media"
	| "breakpoint"
	| "container"
	| "special"
	| "custom"
	| "pattern";

export interface VariantInfo {
	/** The variant as typed before the `:` — for patterns, the family prefix. */
	name: string;
	kind: VariantKind;
	/** What the variant emits — a selector suffix, an at-rule, or (for
	 *  patterns) a description of the accepted form. */
	wraps: string;
}

/** Open-ended variant families that take a payload rather than a fixed name.
 *  Enumerated for editor completions; the resolver is the validator. */
const VARIANT_PATTERNS: readonly VariantInfo[] = Object.freeze([
	...PREFIX_FAMILIES.map(
		({ prefix, pattern }): VariantInfo => ({ name: prefix, kind: "pattern", wraps: pattern }),
	),
	...WIDTH_RANGES.map(
		({ prefix, pattern }): VariantInfo => ({ name: prefix, kind: "pattern", wraps: pattern }),
	),
	{ name: "[…]", kind: "pattern", wraps: "[selector], [&_p], [@media(…)]: arbitrary variant" },
]);

/** What a variant is listed as wrapping: its at-rule, or what it says about the element. */
function wrapsOf(wrapper: VariantWrapper): string {
	switch (wrapper.kind) {
		case "at-rule":
			return wrapper.atRule;
		case "starting-style":
			return "@starting-style";
		case "state":
			return wrapper.state;
		case "selector":
		case "alternate":
			return wrapper.selector;
	}
}

/**
 * Every variant `theme` resolves, for editor tooling: each concrete one, then
 * the open-ended pattern families. A breakpoint and its container form are
 * listed only when they resolve: a breakpoint whose value is not a CSS length
 * does not.
 */
export function listVariants(theme: ResolvedTheme): VariantInfo[] {
	const out: VariantInfo[] = [];
	const list = (name: string, kind: VariantKind): void => {
		const wrapper = resolveVariant(name, theme);
		if (wrapper !== null) out.push({ name, kind, wraps: wrapsOf(wrapper) });
	};
	for (const name of Object.keys(theme.breakpoints)) {
		list(name, "breakpoint");
		list(`@${name}`, "container");
	}
	for (const [name, { kind }] of Object.entries(FIXED_VARIANTS)) list(name, kind);
	for (const name of customVariantNames(theme)) list(name, "custom");
	out.push(...VARIANT_PATTERNS);
	return out;
}
