/**
 * The PostCSS nodes `@apply` expansion builds: the printer of the tree a class
 * is placed into (`placeUnderBranch`, cascade/wrappers.ts) — declarations,
 * rules and at-rules. Each copies the source position of the node it stands in
 * for, so a source map still points at the `@apply` the author wrote.
 */

import postcss, { type AtRule, type ChildNode, type Node, type Rule } from "postcss";
import { CC_AT } from "../../chars.js";
import { atRuleParts } from "../../cascade/wrappers.js";
import type {
	CSSDeclaration,
	DeclarationTree,
	UtilityNestedBlock,
} from "../../utilities/result.js";

/** Copy `from`'s source position onto a freshly built node, when it has one. */
export function applySource<T extends Node>(node: T, from: Node): T {
	if (from.source) node.source = from.source;
	return node;
}

/** A declaration node, `!important` when the declaration is, placed at `from`. */
export function declNode(d: CSSDeclaration, from: Node): ChildNode {
	return applySource(
		postcss.decl({ prop: d.property, value: d.value, important: d.important === true }),
		from,
	);
}

/**
 * An at-rule node from its text form, `@media (width >= 40rem)`, split where
 * the cascade splits it (cascade/wrappers.ts), for a variant's wrapper and a
 * custom utility's nested `@media` alike.
 */
function atRuleNode(atRule: string, from: Node): AtRule {
	return applySource(postcss.atRule(atRuleParts(atRule)), from);
}

/**
 * The node for one nested block of a placed class. An `@`-prefixed prelude (a
 * variant's `@media`, `@starting-style`, a custom utility's nested `@media`)
 * becomes an AtRule; anything else a Rule. Children recurse, so the nesting is
 * kept as placed.
 */
function blockNode(block: UtilityNestedBlock, from: Node): ChildNode {
	const node: Rule | AtRule =
		block.selector.charCodeAt(0) === CC_AT
			? atRuleNode(block.selector, from)
			: applySource(postcss.rule({ selector: block.selector }), from);
	for (const d of block.declarations) node.append(declNode(d, from));
	for (const child of block.nested) node.append(blockNode(child, from));
	return node;
}

/**
 * The nodes for what a level holds, in order: its declarations, then its
 * nested blocks — what `placeUnderBranch` placed, printed where the caller puts
 * it.
 */
export function contentNodes(content: DeclarationTree, from: Node): ChildNode[] {
	const nodes: ChildNode[] = [];
	for (const d of content.declarations) nodes.push(declNode(d, from));
	for (const block of content.nested) nodes.push(blockNode(block, from));
	return nodes;
}
