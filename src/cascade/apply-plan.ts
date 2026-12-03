/**
 * Where a stylesheet `@apply` puts what it emits: the placement policy, apart
 * from any host's tree.
 *
 * The classes of one `@apply`, sorted into the rules they emit
 * (`bucketAppliedClasses`, cascade/apply.ts), still have to be placed: the
 * declarations with no variant where the `@apply` stands, each nested or
 * variant rule beside the rule it sits in, after the ones its earlier `@apply`s
 * emitted, and — once a `group-*` variant re-anchors on the group root the rule
 * is nested in — every variant rule at the document root, under the selector
 * its nesting composes to. That is engine semantics, not PostCSS's, so it is
 * decided here, on selectors and {@link DeclarationTree}s, and a host only
 * prints the plan: the PostCSS plugin into its AST (postcss/apply.ts), and any
 * other surface into its own tree. The limits a stylesheet's `@apply` is held
 * to are the PostCSS pass's, the one surface that expands a stylesheet's.
 *
 * Nothing here imports a host. It reads the cascade's trees and the selector
 * reader, which is what lets it stand beside cascade/apply.ts, where every
 * surface may read it: the PostCSS plugin and the CLI's build alike.
 */

import type { AppliedBuckets } from "./apply.js";
import {
	applyVariantWrappers,
	IN_PLACE,
	placeUnderBranch,
	type RelationalTest,
	type VariantWrapper,
} from "./wrappers.js";
import type { CSSDeclaration, DeclarationTree } from "../utilities/result.js";
import { nestedSelector, withState } from "./selectors.js";

// ---------------------------------------------------------------------------
// Nesting
// ---------------------------------------------------------------------------

/**
 * A rule's place in the nesting tree: the selectors of the rules it is nested
 * in and its own, outermost first, and the index among them of the nearest
 * group root — a rule containing `@apply group` — or -1 when none encloses it.
 * The host reads it off its tree (postcss/apply-nesting.ts).
 *
 * The chain is composed once, with a group's state already on the root, by the
 * cascade's composer of selector text (cascade/selectors.ts): a selector composed
 * and then taken apart again by prefix is only right for one combinator.
 */
export interface Nesting {
	readonly chain: readonly string[];
	readonly root: number;
}

/**
 * Whether a wrapper is a `group-*` test on the bare `.group` marker — the one a
 * rule declaring `@apply group` stands for. A named group (`group-hover/item`)
 * tests an ancestor carrying `group/item`, which such a rule is not.
 */
function testsGroupMarker(
	w: VariantWrapper,
): w is VariantWrapper & { readonly kind: "selector"; readonly relational: RelationalTest } {
	return w.kind === "selector" && w.relational?.kind === "group" && w.relational.name === null;
}

/** Whether a variant stack re-anchors on the group root its rule is nested in. */
function reanchors(wrappers: readonly VariantWrapper[], nesting: Nesting): boolean {
	return nesting.root !== -1 && wrappers.some(testsGroupMarker);
}

/**
 * Where a variant rule of the `@apply` goes at the document root: the selector
 * its nesting composes to, and the wrappers still to fold over it.
 *
 * A test on the bare `.group` marker is the group root in that state, so the
 * state is written onto the root where it stands in the chain, and the chain is
 * composed after: `.card { @apply group; &:focus-visible { … } }` is
 * `.card:hover:focus-visible`, `.x &` under it is `.x .card:hover`, and the
 * rule that declares the group is itself in it. Every marker test of the stack
 * is a state of that one element, so `group-hover:group-focus:` is
 * `.card:hover:focus`. Each branch of a list root takes the state, so
 * `.card, .panel` is `.card:hover, .panel:hover`. The stack's other wrappers
 * fold over the composed selector as they do over any.
 */
function placeAtRoot(
	wrappers: readonly VariantWrapper[],
	nesting: Nesting,
): { readonly selector: string; readonly wrappers: readonly VariantWrapper[] } {
	if (!reanchors(wrappers, nesting)) return { selector: nestedSelector(nesting.chain), wrappers };
	let state = "";
	const others: VariantWrapper[] = [];
	for (const w of wrappers) {
		if (testsGroupMarker(w)) state += w.relational.state;
		else others.push(w);
	}
	const chain = nesting.chain.map((selector, i) =>
		i === nesting.root ? withState(selector, state) : selector,
	);
	return { selector: nestedSelector(chain), wrappers: others };
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/** The rule one `@apply` stands in, as the plan reads it. */
export interface ApplyRule {
	readonly selector: string;
	/** Its nesting, read only when a rule emitted at the document root needs it. */
	readonly nesting: () => Nesting;
	/** Whether the pass found any group root at all: with none, no variant re-anchors. */
	readonly groupPass: boolean;
	/**
	 * Whether an earlier `@apply` of this rule emitted its variant rules at the
	 * document root. Every later one emits there too, after them, or its rules
	 * would land before them.
	 */
	readonly atRoot: boolean;
}

/** One thing an `@apply` emits beside its rule, and whether it goes to the document root. */
export interface PlacedBlock {
	readonly atRoot: boolean;
	/**
	 * A rule of a built-in's child selector (`divide-*`, `space-*`) — `selector`
	 * with its declarations, which the host builds at its rule, so it maps to the
	 * rule — or a variant's content, printed at the `@apply`.
	 */
	readonly block:
		| {
				readonly kind: "rule";
				readonly selector: string;
				readonly declarations: readonly CSSDeclaration[];
		  }
		| { readonly kind: "content"; readonly content: DeclarationTree };
}

/** Where one `@apply`'s classes go. */
export interface ApplyPlan {
	/** What goes where the `@apply` stands: declarations, then nested blocks. */
	readonly inPlace: DeclarationTree;
	/** What goes beside the rule, in order. */
	readonly beside: readonly PlacedBlock[];
	/** {@link ApplyRule.atRoot} for the rule's next `@apply`. */
	readonly atRoot: boolean;
}

/**
 * The placement of one `@apply`'s `buckets` in `rule`.
 *
 * - The classes with no variant go where the `@apply` stands: their
 *   declarations, then the custom utilities' nested blocks as native CSS
 *   nesting.
 * - One rule per child selector of those classes, with `&` filled in by each
 *   branch of the rule's selector — the way a variant's template is filled
 *   ({@link applyVariantWrappers}), so `.a, .b` gives `:where(.a > …),
 *   :where(.b > …)`, never one `:where()` whose list matches `.a` itself. Once
 *   an earlier `@apply` of the rule went to the document root, it goes there
 *   too, under the selectors of the rules the parent is nested in.
 * - One rule per variant bucket, in cascade order: the bucket's classes placed
 *   under each branch of its variants (`placeUnderBranch`), as a class in markup
 *   is under its own selector, each branch after the previous one. When any
 *   bucket uses a `group-*` variant that re-anchors, every variant rule of the
 *   `@apply` goes to the document root under the selector its nesting composes
 *   to ({@link placeAtRoot}), so that source order rather than nesting position
 *   decides the cascade between the group rules and their peers.
 *
 * Beside the rule means after what the rule's earlier `@apply`s emitted, so a
 * rule's statements emit in the order they are written, each in cascade order —
 * the order a custom utility's body gives its statements' blocks
 * (cascade/custom-body.ts).
 */
export function planApply(buckets: AppliedBuckets, rule: ApplyRule): ApplyPlan {
	const beside: PlacedBlock[] = [];
	const nested = rule.atRoot;
	for (const [nestedSel, declarations] of buckets.nested) {
		const [{ selector }] = applyVariantWrappers(rule.selector, [
			{ kind: "selector", selector: nestedSel },
		]);
		const placed = nested
			? nestedSelector([...rule.nesting().chain.slice(0, -1), selector])
			: selector;
		beside.push({ atRoot: nested, block: { kind: "rule", selector: placed, declarations } });
	}

	const atRoot =
		rule.atRoot ||
		(rule.groupPass &&
			[...buckets.variants.values()].some((bucket) => reanchors(bucket.wrappers, rule.nesting())));
	for (const bucket of buckets.variants.values()) {
		if (bucket.declarations.length === 0 && bucket.nested.length === 0) continue;
		// A rule emitted at the document root has no `&` context, so its base is
		// the selector its nesting composes to, a group root's state included.
		const { selector, wrappers } = atRoot
			? placeAtRoot(bucket.wrappers, rule.nesting())
			: { selector: rule.selector, wrappers: bucket.wrappers };
		// A wrapper with an `alternate` fans out into more than one branch, and
		// each branch becomes its own rule.
		for (const branch of applyVariantWrappers(selector, wrappers)) {
			beside.push({
				atRoot,
				block: { kind: "content", content: placeUnderBranch(bucket, branch) },
			});
		}
	}
	return { inPlace: placeUnderBranch(buckets.base, IN_PLACE), beside, atRoot };
}
