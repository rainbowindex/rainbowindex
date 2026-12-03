/**
 * What a custom `@utility` body emits: its declarations where they stand, each
 * `@apply` expanded in place through the same class resolution, cascade order,
 * variant wrappers and placement a class in markup goes through. The class's
 * suffix and `/modifier` are the utility layer's to write into the result
 * (utilities/custom.ts).
 *
 * The cascade layer's half of the custom utility: the index and the body tree
 * are the utility layer's (utilities/custom-index.ts), and the resolver that
 * composes the two is utilities/custom.ts. The built-in resolver is injected
 * there, so the mutual recursion (custom bodies may `@apply` built-ins;
 * resolveUtility falls back to custom utilities) never becomes a module cycle.
 * The tree arrives with its `@apply` classes already parsed, so this reads the
 * utility layer's types and none of its code.
 */

import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { CustomUtilityBodyNode } from "../utilities/result.js";
import type { CSSDeclaration, DeclarationTree, UtilityNestedBlock } from "../utilities/result.js";
import type { ParsedUtility } from "../utilities/result.js";
import type { Report } from "../report.js";
import { type AppliedUtilities, bucketAppliedClasses, resolveAppliedClasses } from "./apply.js";
import { applyVariantWrappers } from "./wrappers.js";
import { IN_PLACE, placeUnderBranch } from "./wrappers.js";

/** What expanding one utility's `@apply` statements reads, fixed for the whole body. */
export interface ApplyExpansion {
	/** The utility whose body this is, named by the diagnostics its classes raise. */
	readonly utility: string;
	readonly theme: ResolvedTheme;
	/** What an applied class resolves through: the utility resolver with this
	 *  body's `@apply` path already bound (utilities/custom.ts), and the layer's
	 *  check of a list. */
	readonly utilities: AppliedUtilities;
	/** Where the classes' problems are reported, in the order they are found. */
	readonly report: Report;
}

/**
 * Resolve one `@apply` statement into `outDecls`/`outNested`.
 *
 * The classes go through the steps a stylesheet `@apply` takes, with this
 * body's own resolver: checked, resolved, reported in this body's name and put
 * in cascade order (`resolveAppliedClasses`, cascade/apply.ts), then sorted
 * into the rules they share (`bucketAppliedClasses`). Each rule is placed under
 * each branch of its variants (`placeUnderBranch`, cascade/wrappers.ts)
 * relative to the utility's own rule, `&`, as the engine places a class in
 * markup under its selector.
 *
 * The classes with no variant add their declarations to the level that applied
 * them, and their nested blocks under that level. The classes of a variant
 * stack cannot: their declarations only hold under a condition, so they become
 * one nested block, where the earliest of them stands — `hover:(bg-brand
 * underline)` is one `&:hover { … }`, `md:p-8` is `@media (…) { … }` — as they
 * are one rule in a stylesheet. So are the classes that declare under one
 * child selector (`space-x-*`, `divide-*`). A rule is one statement's: two
 * `@apply` lines of one variant are two blocks, as they are two rules in a
 * stylesheet, and a statement's blocks follow the blocks of the statements
 * before it, as a stylesheet's lines emit in the order they are written.
 */
function expandApplyClasses(
	classes: readonly ParsedUtility[],
	expansion: ApplyExpansion,
	outDecls: CSSDeclaration[],
	outNested: UtilityNestedBlock[],
): void {
	const { theme, utilities, utility, report } = expansion;
	const { applied } = resolveAppliedClasses(classes, theme, utilities, utility, report);
	const { base, nested, variants } = bucketAppliedClasses(applied);
	const place = (content: DeclarationTree): void => {
		outDecls.push(...content.declarations);
		outNested.push(...content.nested);
	};
	place(base);
	for (const [nestedSelector, declarations] of nested) {
		place(placeUnderBranch({ declarations, nested: [], nestedSelector }, IN_PLACE));
	}
	for (const bucket of variants.values()) {
		for (const branch of applyVariantWrappers("&", bucket.wrappers)) {
			place(placeUnderBranch(bucket, branch));
		}
	}
}

/**
 * Expand one body level into what it emits: its statements in source order — a
 * declaration where it stands, an `@apply` at its position — and then its
 * authored nested blocks, recursively. Blocks inherited from applied utilities
 * therefore come before the author's own, which win the cascade on conflict.
 * Blocks left with nothing in them are pruned.
 *
 * `expansion` is null when expansion is suppressed (no directives, circular
 * reference, or depth limit) and applied classes are skipped.
 */
export function expandLevel(
	node: CustomUtilityBodyNode,
	expansion: ApplyExpansion | null,
): DeclarationTree {
	const declarations: CSSDeclaration[] = [];
	const nested: UtilityNestedBlock[] = [];
	for (const statement of node.statements) {
		if (statement.kind === "declaration") {
			declarations.push(statement.declaration);
		} else if (expansion) {
			expandApplyClasses(statement.classes, expansion, declarations, nested);
		}
	}
	for (const child of node.nested) {
		const content = expandLevel(child, expansion);
		if (content.declarations.length === 0 && content.nested.length === 0) continue;
		nested.push({
			selector: child.selector,
			declarations: content.declarations,
			nested: content.nested,
		});
	}
	return { declarations, nested };
}
