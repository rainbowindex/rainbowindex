/**
 * What every surface that expands an `@apply` does with one statement's class
 * list: the PostCSS pass over a stylesheet, a custom utility's body, and the
 * compile pipeline's check of a stylesheet's own `@apply`. One step — check the
 * list, resolve each class, report what does not resolve, put the rest in
 * cascade order ({@link resolveAppliedClasses}) — so no two of them can differ
 * in any of it. The two that emit then sort the classes into the rules they
 * share ({@link bucketAppliedClasses}), so a stylesheet rule and a utility's
 * body put the same classes in the same rules.
 *
 * Each takes the classes already parsed, and the utility layer as the surface
 * holds it ({@link AppliedUtilities}): the cascade sits below that layer and
 * runs none of its code, so what a class resolves to and what a list is checked
 * for are both handed down — the one by the surface, the other by the layer.
 */

import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { CSSDeclaration, DeclarationTree, UtilityResult } from "../utilities/result.js";
import type { ParsedUtility } from "../utilities/result.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import { compareCascadeKeys } from "./ordering.js";
import {
	type ResolvedClass,
	resolveClass,
	type UnresolvedClass,
	unknownVariant,
} from "./resolve-class.js";
import type { VariantWrapper } from "./wrappers.js";

/**
 * The utility layer as an applied class list reads it, handed down by the
 * surface and built by the layer (utilities/applied.ts, `appliedUtilities`):
 * the resolver is the surface's, the list check the layer's.
 */
export interface AppliedUtilities {
	/** A class's utility, resolved the way the surface resolves one. */
	readonly resolve: (parsed: ParsedUtility) => UtilityResult | null;
	/** What the layer checks of a list as a whole: a family and a weight named
	 *  side by side (utilities/font.ts, `checkAppliedFontWeights`). */
	readonly checkList: (
		classes: readonly ParsedUtility[],
		theme: ResolvedTheme,
		report: Report,
	) => void;
}

/** One statement's classes, resolved. */
export interface AppliedClasses {
	/** The classes that compile, in the order they take as standalone rules. */
	readonly applied: readonly ResolvedClass[];
	/** The classes that do not, each with why. */
	readonly failed: ReadonlyArray<{ readonly parsed: ParsedUtility; readonly why: UnresolvedClass }>;
}

/**
 * What a class an `@apply` names that does not resolve is reported as, or null.
 * Here, beside the one step that resolves an `@apply`'s classes, and nowhere
 * else: a surface that reports one has gone through that step.
 *
 * A marker and a class that declares nothing say nothing, as in markup
 * (`unresolvedInMarkup`, cascade/resolve-class.ts). RI-1004 names the variant
 * and where the class was written; RI-1005 drops a class nothing resolves,
 * which in an `@apply` is always meant as one.
 */
function unresolvedInApply(
	unresolved: UnresolvedClass,
	parsed: ParsedUtility,
	utility: string | null,
): Diagnostic | null {
	const where = `"${parsed.raw}" in @apply${utility === null ? "" : ` in @utility "${utility}"`}`;
	switch (unresolved.reason) {
		case "marker":
		case "empty":
			return null;
		case "unknown-variant":
			return unknownVariant(unresolved.variant, where);
		case "unknown-utility":
			return diagnostic(
				"RI-1005",
				`Unknown utility ${where}. Correct the class name. The class was skipped.`,
			);
	}
}

/**
 * The classes one `@apply` names, resolved and in the order they take as
 * standalone rules (cascade/ordering.ts), not the order they were listed in:
 * `@apply pt-8 p-4` keeps the top padding, as a class attribute does. The sort
 * is stable, so classes whose keys tie keep the order they were listed in.
 *
 * The list is checked as a whole first, per statement — so a family and a
 * weight from two separate `@apply` lines, which can sit in different blocks,
 * are never paired — then each class resolves through {@link resolveClass}
 * with the surface's own utility resolver, and one that does not is reported
 * ({@link unresolvedInApply}) and left out. `utility` is the custom `@utility`
 * whose body holds the `@apply`, or null for a stylesheet rule's.
 */
export function resolveAppliedClasses(
	classes: readonly ParsedUtility[],
	theme: ResolvedTheme,
	utilities: AppliedUtilities,
	utility: string | null,
	report: Report,
): AppliedClasses {
	utilities.checkList(classes, theme, report);
	const applied: ResolvedClass[] = [];
	const failed: Array<AppliedClasses["failed"][number]> = [];
	for (const parsed of classes) {
		const resolved = resolveClass(parsed, theme, utilities.resolve);
		if (resolved.ok) {
			applied.push(resolved);
			continue;
		}
		failed.push({ parsed, why: resolved });
		const found = unresolvedInApply(resolved, parsed, utility);
		if (found !== null) report.report(found);
	}
	return { applied: applied.sort((a, b) => compareCascadeKeys(a.order, b.order)), failed };
}

/** The classes whose variant wrappers emit one rule, and what that rule holds. */
export interface VariantBucket extends DeclarationTree {
	wrappers: readonly VariantWrapper[];
	/** The child selector its classes declare under, which every class in it shares. */
	readonly nestedSelector?: string;
}

/**
 * One statement's resolved classes by the rule their declarations are emitted
 * in: the rule the statement stands in, a rule under a built-in's child
 * selector (`divide-*`, `space-*`), or a variant rule.
 *
 * The classes arrive in cascade order ({@link resolveAppliedClasses}), so every
 * bucket fills in that order, and the variant buckets are created in it: one
 * rule per variant stack, placed where its earliest class is — `@apply md:p-8
 * sm:p-2` emits the sm rule first, as a class attribute does, so md still wins
 * from md up. Within a class, declarations keep the order its generator wrote.
 *
 * The buckets are one statement's, and cascade order is the order inside one:
 * each surface emits a statement's rules after those of the statements before
 * it in the same rule, so across `@apply` lines the order they are written
 * decides — `@a hover:…; @a active:…;` puts the press after the pointer.
 */
export interface AppliedBuckets {
	base: DeclarationTree;
	nested: Map<string, CSSDeclaration[]>;
	variants: Map<string, VariantBucket>;
}

/**
 * Sort one statement's classes into the rules they emit
 * ({@link AppliedBuckets}), for a stylesheet `@apply`
 * (integrations/postcss/apply.ts) and a custom utility's body
 * (cascade/custom-body.ts), so `refused:(a b)` is one rule on both, and neither
 * can come to emit the classes of one variant as two.
 */
export function bucketAppliedClasses(applied: readonly ResolvedClass[]): AppliedBuckets {
	const buckets: AppliedBuckets = {
		base: { declarations: [], nested: [] },
		nested: new Map(),
		variants: new Map(),
	};
	for (const { result, wrappers } of applied) {
		const { declarations, nestedSelector } = result;
		if (wrappers.length === 0 && nestedSelector === undefined) {
			buckets.base.declarations.push(...declarations);
			buckets.base.nested.push(...result.nested);
		} else if (wrappers.length === 0 && nestedSelector !== undefined) {
			// `nestedSelector` comes only from built-ins, which carry no nested blocks.
			let list = buckets.nested.get(nestedSelector);
			if (!list) {
				list = [];
				buckets.nested.set(nestedSelector, list);
			}
			list.push(...declarations);
		} else {
			const key = variantKey(wrappers, nestedSelector);
			let bucket = buckets.variants.get(key);
			if (!bucket) {
				bucket = { wrappers, nestedSelector, declarations: [], nested: [] };
				buckets.variants.set(key, bucket);
			}
			bucket.declarations.push(...declarations);
			bucket.nested.push(...result.nested);
		}
	}
	return buckets;
}

/**
 * What of a wrapper is in {@link variantKey}: everything that changes what it
 * emits or how `@apply` treats it — the selector, the at-rule,
 * `@starting-style`, the group or peer test, and the `alternate` a `dark:` under
 * the appearance strategy emits — as `[selector, atRule, startingStyle,
 * relational, alternate]`, null where the form has none. A switch over every
 * form, so a form added to {@link VariantWrapper} is a type error here until it
 * is decided. A state keys as the selector it is a reading of: what the
 * selector says when that is all it says emits nothing of its own.
 */
function keyFieldsOf(w: VariantWrapper): unknown[] {
	switch (w.kind) {
		case "state":
			return [w.selector, null, null, null, null];
		case "selector":
			return [w.selector, null, null, w.relational ?? null, null];
		case "at-rule":
			return [w.selector ?? null, w.atRule, null, null, null];
		case "starting-style":
			return [null, null, true, null, null];
		case "alternate":
			return [w.selector, null, null, null, keyFieldsOf(w.alternate)];
	}
}

/** The bucket a class's variant rule joins: classes whose wrappers emit the same rule share one. */
function variantKey(wrappers: readonly VariantWrapper[], nestedSelector?: string): string {
	return JSON.stringify([wrappers.map(keyFieldsOf), nestedSelector ?? null]);
}
