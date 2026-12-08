/**
 * What a custom `@utility` body emits: its declarations where they stand, each
 * `@apply` expanded in place through the same class resolution, cascade order
 * and placement plan a stylesheet's `@apply` goes through. The class's suffix
 * and `/modifier` are the utility layer's to write into the result.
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
import { type AppliedUtilities, resolveAppliedClasses } from "./apply.js";
import { type ApplyRule, type Nesting, type PlacedBlock, planApply } from "./apply-plan.js";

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

/** A body level's nesting: its own rule, `&`, with no group root around it. */
const BODY_NESTING: Nesting = Object.freeze({ chain: Object.freeze(["&"]), root: -1 });

/**
 * The rule an `@apply` in a body stands in, as the plan reads it: `&`, the
 * utility's own rule, wherever a class lands. Nothing encloses it here, so no
 * `group-*` variant re-anchors and nothing goes to a document root: every rule
 * the plan places beside it is a block nested at this level.
 */
const BODY_RULE: ApplyRule = Object.freeze({
	selector: "&",
	nesting: () => BODY_NESTING,
	atRoot: false,
});

/** A rule the plan places beside the body's own, as the nested block it is at this level. */
function nestedAtLevel({ block }: PlacedBlock): DeclarationTree {
	if (block.kind === "content") return block.content;
	return {
		declarations: [],
		nested: [{ selector: block.selector, declarations: [...block.declarations], nested: [] }],
	};
}

/**
 * Resolve one `@apply` statement into `outDecls`/`outNested`.
 *
 * The classes go through the steps a stylesheet `@apply` takes, with this
 * body's own resolver: checked, resolved, reported in this body's name and put
 * in cascade order (`resolveAppliedClasses`, cascade/apply.ts), then placed by
 * the same plan (`planApply`, cascade/apply-plan.ts) in the utility's own rule,
 * `&`, as the engine places a class in markup under its selector.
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
	const plan = planApply(applied, BODY_RULE);
	for (const content of [plan.inPlace, ...plan.beside.map(nestedAtLevel)]) {
		outDecls.push(...content.declarations);
		outNested.push(...content.nested);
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
