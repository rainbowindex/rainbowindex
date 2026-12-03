/**
 * CSS nesting as `@apply` expansion reads it off the PostCSS tree: the chain of
 * selectors a rule is nested in, and where in it the nearest group root stands
 * ({@link Nesting}, cascade/apply-plan.ts) — what a variant emitted at the
 * document root needs, where `&` has no context. What the plan does with it is
 * apply-plan.ts's; this is the PostCSS side's reading of its own tree.
 */

import type { Container, Document, Node, Rule } from "postcss";
import type { Nesting } from "../../cascade/apply-plan.js";

/** Whether a node is a rule. PostCSS's parent types hold no discriminant to narrow by. */
export function isRule(node: Node | Document | undefined): node is Rule {
	return node?.type === "rule";
}

/**
 * Read `rule`'s nesting in one walk up its parent chain. For
 * `&:not([data-active])` nested inside `a` inside `nav` inside
 * `[data-slot="sidebar"]`, the chain is those four selectors, which compose to
 * `[data-slot="sidebar"] nav a:not([data-active])`.
 */
export function nestingOf(rule: Rule, groupRoots: ReadonlySet<Rule>): Nesting {
	const rules: Rule[] = [];
	for (let node: Container | Document | undefined = rule; node; node = node.parent) {
		if (isRule(node)) rules.unshift(node);
	}
	let root = rules.length - 1;
	while (root >= 0 && !groupRoots.has(rules[root])) root--;
	return { chain: rules.map((nested) => nested.selector), root };
}
