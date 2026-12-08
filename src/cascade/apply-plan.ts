/**
 * Where an `@apply`'s classes go: sorted into the rules they emit, and each of
 * those rules placed — the placement policy, apart from any host's tree.
 *
 * The classes of one `@apply`, resolved and in cascade order
 * (`resolveAppliedClasses`, cascade/apply.ts), still have to be placed: the
 * declarations with no variant where the `@apply` stands, each child-selector
 * or variant rule beside the rule it sits in, after the ones its earlier
 * `@apply`s emitted, and — once a `group-*` variant re-anchors on the group
 * root the rule is nested in — every variant rule at the document root, under
 * the selector its nesting composes to. That is engine semantics, not
 * PostCSS's, so it is decided here, on selectors and {@link DeclarationTree}s,
 * and every surface that emits an `@apply`'s rules is a host that only prints
 * the plan into its own tree: a stylesheet's PostCSS AST, a custom utility
 * body's nested blocks. The limits a stylesheet's `@apply` is held to are the
 * PostCSS pass's, the one surface that expands a stylesheet's.
 *
 * Nothing here imports a host: it reads the cascade's trees and composes
 * selector text, so every surface may read it.
 */

import type { CSSDeclaration, DeclarationTree } from "../utilities/result.js";
import type { ResolvedClass } from "./resolve-class.js";
import { composeNesting, fillEachBranch, withState } from "./selectors.js";
import {
	applyVariantWrappers,
	IN_PLACE,
	placeUnderBranch,
	type RelationalTest,
	type VariantWrapper,
} from "./wrappers.js";

// ---------------------------------------------------------------------------
// Nesting
// ---------------------------------------------------------------------------

/**
 * A rule's place in the nesting tree: the selectors of the rules it is nested
 * in and its own, outermost first, and the index among them of the nearest
 * group root — a rule containing `@apply group` — or -1 when none encloses it.
 * The host reads it off its tree.
 *
 * The chain is composed once, with a group's state already on the root, by the
 * cascade's composer of selector text ({@link composeNesting}): a selector
 * composed and then taken apart again by prefix is only right for one
 * combinator.
 */
export interface Nesting {
	readonly chain: readonly string[];
	readonly root: number;
}

/** The rule one `@apply` stands in, as the plan reads it. */
export interface ApplyRule {
	/** What `&` stands for in what the plan places. */
	readonly selector: string;
	/**
	 * Its nesting, read only for a variant stack that tests the bare group
	 * marker, and for a rule emitted at the document root.
	 */
	readonly nesting: () => Nesting;
	/**
	 * Whether an earlier `@apply` of this rule emitted its variant rules at the
	 * document root. Every later one emits there too, after them, or its rules
	 * would land before them.
	 */
	readonly atRoot: boolean;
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

/**
 * Whether a variant stack re-anchors on the group root its rule is nested in:
 * it tests the bare marker, and a group root encloses the rule. The stack is
 * read first, so the nesting is read only for one that could.
 */
function reanchors(wrappers: readonly VariantWrapper[], rule: ApplyRule): boolean {
	return wrappers.some(testsGroupMarker) && rule.nesting().root !== -1;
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
	rule: ApplyRule,
): { readonly selector: string; readonly wrappers: readonly VariantWrapper[] } {
	const nesting = rule.nesting();
	if (!reanchors(wrappers, rule)) return { selector: composeNesting(nesting.chain), wrappers };
	let state = "";
	const others: VariantWrapper[] = [];
	for (const w of wrappers) {
		if (testsGroupMarker(w)) state += w.relational.state;
		else others.push(w);
	}
	const chain = nesting.chain.map((selector, i) =>
		i === nesting.root ? withState(selector, state) : selector,
	);
	return { selector: composeNesting(chain), wrappers: others };
}

// ---------------------------------------------------------------------------
// The rules the classes emit
// ---------------------------------------------------------------------------

/**
 * The classes of one `@apply` that emit one rule, and what that rule holds:
 * the classes that share a variant stack and a child selector. The one with
 * neither is the rule the `@apply` stands in.
 */
interface RuleBucket extends DeclarationTree {
	readonly wrappers: readonly VariantWrapper[];
	/** The child selector its classes declare under (`divide-*`, `space-*`), which every class in it shares. */
	readonly nestedSelector?: string;
}

/**
 * What of a wrapper is in {@link ruleKey}: everything that changes what it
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

/** The rule a class's output joins: classes whose wrappers and child selector emit the same rule share one. */
function ruleKey(wrappers: readonly VariantWrapper[], nestedSelector: string | undefined): string {
	return JSON.stringify([wrappers.map(keyFieldsOf), nestedSelector ?? null]);
}

/** The key of the rule the `@apply` stands in: no variant, no child selector. */
const IN_PLACE_KEY = ruleKey([], undefined);

/**
 * One `@apply`'s classes by the rule their declarations are emitted in: the
 * rule the `@apply` stands in first, then each rule beside it — one per child
 * selector of a built-in (`divide-*`, `space-*`) and one per variant stack.
 * Classes whose wrappers emit the same rule share one, so `refused:(a b)` is
 * one rule on every surface, never one per class.
 *
 * The classes arrive in cascade order, so every rule fills in that order and is
 * created in it, where its earliest class is: `@apply md:p-8 sm:p-2` emits the
 * sm rule first, as a class attribute does, so md still wins from md up. A
 * class with no variant sorts before every class with one (cascade/ordering.ts),
 * so each child selector's rule comes before every variant rule. Within a
 * class, declarations keep the order its generator wrote.
 *
 * The rules are one statement's, and cascade order is the order inside one: a
 * host emits a statement's rules after those of the statements before it in
 * the same rule, so across `@apply` lines the order they are written decides —
 * `@a hover:…; @a active:…;` puts the press after the pointer.
 */
function rulesOf(applied: readonly ResolvedClass[]): RuleBucket[] {
	const rules = new Map<string, RuleBucket>([
		[IN_PLACE_KEY, { wrappers: [], declarations: [], nested: [] }],
	]);
	for (const { result, wrappers } of applied) {
		const key = ruleKey(wrappers, result.nestedSelector);
		let rule = rules.get(key);
		if (rule === undefined) {
			rule = { wrappers, nestedSelector: result.nestedSelector, declarations: [], nested: [] };
			rules.set(key, rule);
		}
		rule.declarations.push(...result.declarations);
		rule.nested.push(...result.nested);
	}
	return [...rules.values()];
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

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
 * The placement of one `@apply`'s classes in `rule`: `applied` resolved and in
 * cascade order, sorted into the rules they emit ({@link rulesOf}).
 *
 * - The classes with no variant and no child selector go where the `@apply`
 *   stands: their declarations, then the custom utilities' nested blocks as
 *   native CSS nesting.
 * - One rule per child selector of the classes with no variant, a rule of its
 *   own beside the `@apply`'s, with `&` filled in by each branch of the rule's
 *   selector ({@link fillEachBranch}), as a variant's template is filled. Once
 *   an earlier `@apply` of the rule went to the document root, it goes there
 *   too, under the selectors of the rules the parent is nested in.
 * - One rule per variant stack, in cascade order: its classes placed under each
 *   branch of its variants (`placeUnderBranch`), as a class in markup is under
 *   its own selector, each branch after the previous one. When any stack uses a
 *   `group-*` variant that re-anchors, every variant rule of the `@apply` goes
 *   to the document root under the selector its nesting composes to
 *   ({@link placeAtRoot}), so that source order rather than nesting position
 *   decides the cascade between the group rules and their peers.
 *
 * Beside the rule means after what the rule's earlier `@apply`s emitted, so a
 * rule's statements emit in the order they are written, each in cascade order.
 */
export function planApply(applied: readonly ResolvedClass[], rule: ApplyRule): ApplyPlan {
	const [inPlace, ...rules] = rulesOf(applied);
	const atRoot = rule.atRoot || rules.some(({ wrappers }) => reanchors(wrappers, rule));
	const beside: PlacedBlock[] = [];
	for (const bucket of rules) {
		const { wrappers, nestedSelector } = bucket;
		if (wrappers.length === 0 && nestedSelector !== undefined) {
			const selector = fillEachBranch(nestedSelector, rule.selector);
			const placed = rule.atRoot
				? composeNesting([...rule.nesting().chain.slice(0, -1), selector])
				: selector;
			beside.push({
				atRoot: rule.atRoot,
				block: { kind: "rule", selector: placed, declarations: bucket.declarations },
			});
			continue;
		}
		// A rule emitted at the document root has no `&` context, so its base is
		// the selector its nesting composes to, a group root's state included.
		const base = atRoot ? placeAtRoot(wrappers, rule) : { selector: rule.selector, wrappers };
		// A wrapper with an `alternate` fans out into more than one branch, and
		// each branch becomes its own rule.
		for (const branch of applyVariantWrappers(base.selector, base.wrappers)) {
			beside.push({
				atRoot,
				block: { kind: "content", content: placeUnderBranch(bucket, branch) },
			});
		}
	}
	return { inPlace: placeUnderBranch(inPlace, IN_PLACE), beside, atRoot };
}
