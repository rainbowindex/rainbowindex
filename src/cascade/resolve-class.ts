/**
 * One class, resolved the way every surface that compiles one resolves it: the
 * compiler for a class in markup (engine/index.ts), a stylesheet `@apply`
 * (integrations/postcss/apply.ts), and an `@apply` inside a `@utility` body
 * (cascade/custom-body.ts) — and, when it does not resolve, what it is reported
 * as.
 *
 * What they share is everything up to the output: the utility, then the
 * variants, then `!`, then the cascade key the class has as a standalone rule,
 * and the warning each failure is worded as. Where the output then goes is
 * `placeUnderBranch` (cascade/wrappers.ts), and each surface only prints it — a
 * string rule, PostCSS nodes, nested blocks.
 *
 * It sits below the utility resolver rather than beside it: the resolver is
 * injected, so a custom body's classes resolve through this without a module
 * cycle back into utilities/index.ts, which imports it. The utility layer's
 * types are read here, its code never.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { CSSDeclaration, UtilityResult } from "../utilities/result.js";
import type { ParsedUtility } from "../utilities/result.js";
import { isMarkerClass } from "../vocabulary/markers.js";
import { type CascadeKey, computeCascadeKey } from "./ordering.js";
import { mapDeclarations } from "./tree.js";
import { resolveVariantStack } from "./variants.js";
import type { VariantWrapper } from "./wrappers.js";

/** A class that compiles: what it emits, what wraps it, and where it goes. */
export interface ResolvedClass {
	readonly ok: true;
	/** What the class emits, every declaration `!important` when it was written with `!`. */
	readonly result: UtilityResult;
	/** The class's variants, outermost first. */
	readonly wrappers: readonly VariantWrapper[];
	/** The cascade position the class takes as a standalone rule (cascade/ordering.ts). */
	readonly order: CascadeKey;
}

/**
 * Why a class compiles to nothing. A marker (`group`, `peer/item`) is not a
 * failure — it is valid and ruleless by design — but it is told apart here, where
 * every surface asks, so none can disagree about what a marker is.
 * Nor is `empty`: a defined class that declares nothing — a custom utility a
 * cut in its `@apply` graph emptied (utilities/custom.ts) — which no surface
 * emits a rule for, and none reports, since the cut was said where it was cut.
 */
export type UnresolvedClass =
	| { readonly ok: false; readonly reason: "unknown-utility" | "marker" | "empty" }
	| { readonly ok: false; readonly reason: "unknown-variant"; readonly variant: string };

/** A declaration marked `!important`. */
function markImportant(declaration: CSSDeclaration): CSSDeclaration {
	return declaration.important ? declaration : { ...declaration, important: true };
}

/**
 * What a class written with `!` emits: its result with every declaration marked
 * `!important`, nested blocks included, as a copy — results are shared by
 * caches. Unmarked results come back as they are, so a class without `!`
 * allocates nothing. The `!` is read here, where every surface resolves a class,
 * so no surface can forget it.
 */
function withImportance(result: UtilityResult, important: boolean): UtilityResult {
	return important ? mapDeclarations(result, markImportant) : result;
}

/**
 * Resolve a parsed class. The utility is asked first, so a class whose utility
 * and variant are both unknown is reported for its utility — which is also what
 * lets a marker answer after the resolvers, where a project's own `@utility
 * group { … }` still wins. A class whose utility declares nothing is `empty`
 * once its variants resolve, so an unknown variant on it is still reported.
 */
export function resolveClass(
	parsed: ParsedUtility,
	theme: ResolvedTheme,
	resolveUtility: (parsed: ParsedUtility) => UtilityResult | null,
): ResolvedClass | UnresolvedClass {
	const resolved = resolveUtility(parsed);
	if (resolved === null) {
		return { ok: false, reason: isMarkerClass(parsed) ? "marker" : "unknown-utility" };
	}
	const stack = resolveVariantStack(parsed.variants, theme);
	if (!stack.ok) return { ok: false, reason: "unknown-variant", variant: stack.unknown };
	if (resolved.declarations.length === 0 && resolved.nested.length === 0) {
		return { ok: false, reason: "empty" };
	}
	return {
		ok: true,
		result: withImportance(resolved, parsed.important),
		wrappers: stack.wrappers,
		order: computeCascadeKey(resolved, stack.orders),
	};
}

/**
 * RI-1004, for a class dropped because one of its variants does not resolve.
 * `where` names the class the way its surface wrote it: `"hover:p-4"` in a class
 * list, `"hovr:p-4" in @apply` in a stylesheet rule,
 * `"hovr:p-4" in @apply in @utility "card"` in a custom body — the class, then
 * what holds it.
 */
export function unknownVariant(variant: string, where: string): Diagnostic {
	return diagnostic(
		"RI-1004",
		`Unknown variant "${variant}" in ${where}. Check the spelling, or register it with \`@custom ${variant} { &:where(...) { @slot; } }\`. Built-in variants include hover, focus, dark, data-[attr=value] and arbitrary [selector]. A responsive variant is named by @breakpoint.`,
	);
}

/**
 * What a class in a class list that does not resolve is reported as, or null.
 *
 * - A marker emits nothing by design, and says nothing; so does a class that
 *   declares nothing (`empty`).
 * - RI-1004 names the variant and the class.
 * - A class that nothing resolves says nothing: the scanner reads whole files,
 *   and most such tokens are text rather than classes (RI-1001 is reserved for
 *   it; the class inspector, engine/inspector.ts, gives it a voice).
 *
 * An `@apply`'s classes are worded by the one step that resolves them
 * (cascade/apply.ts), where an unknown class is RI-1005.
 */
export function unresolvedInMarkup(
	unresolved: UnresolvedClass,
	parsed: ParsedUtility,
): Diagnostic | null {
	return unresolved.reason === "unknown-variant"
		? unknownVariant(unresolved.variant, `"${parsed.raw}"`)
		: null;
}
