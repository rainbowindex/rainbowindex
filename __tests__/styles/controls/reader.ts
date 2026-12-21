/**
 * The shared controls (src/styles/controls/), read as a skin meets them: a
 * utility applied to a part of its own, `.part { @a <utility>; }`, compiled
 * after the default theme, and read back as what it paints on the part, the
 * states it binds in nested rules, and the blocks forced colours and the like
 * wrap around them.
 *
 * A state is read in order, a selector nested twice there twice, as the
 * cascade sees it; asked for by selector, a state the part binds twice, or
 * not at all, fails rather than answering one of them.
 */

import type { Container, Root, Rule } from "postcss";
import {
	nestedRules,
	normal,
	ownDeclarations,
	type PropertyValues,
	readRules,
} from "../../helpers/engine/compiled-css.js";
import { expectInOrder, type Placed } from "../../helpers/kit/order.js";
import { compileAfterTheme, controlsTheme } from "../../helpers/engine/shipped-styles.js";

/** `css` compiled after the default theme, as an app's entry compiles it, parsed. */
export async function compiled(css = ""): Promise<Root> {
	return (await compileAfterTheme(css)).result.root;
}

/** The top-level rule `selector` of a compiled sheet, which throws when there is none. */
export function topRule(root: Root, selector = ".part"): Rule {
	const key = normal(selector);
	const found = readRules(root).find((rule) => rule.top && rule.selector === key);
	if (found === undefined) throw new Error(`The sheet has no top-level ${key}.`);
	return found.node;
}

/** The rule `classes`, applied to a part of their own, compile to. */
export async function part(classes: string): Promise<Rule> {
	return topRule(await compiled(`.part { @a ${classes}; }`));
}

/** What `classes` write on a part of their own, without the states they nest. */
export async function paintOf(classes: string): Promise<PropertyValues> {
	return ownDeclarations(await part(classes));
}

/** A state a rule binds: the selector nested in it ({@link normal}), and what it writes there. */
export type State = readonly [selector: string, own: PropertyValues];

/** The states `rule` binds, in the order the cascade sees them, a repeated selector each time. */
export function statesOf(rule: Container): State[] {
	return [...nestedRules(rule)].map(([selector, nested]) => [selector, ownDeclarations(nested)]);
}

/** What `rule` writes under the one state `selector`; it throws for none, and for two. */
export function state(rule: Container, selector: string): PropertyValues {
	return ownDeclarations(nestedRules(rule).rule(selector));
}

/** That `rule` binds each of `selectors`, in the order listed. */
export function expectStatesInOrder(rule: Container, selectors: readonly string[]): void {
	const order = [...nestedRules(rule).keys()];
	expectInOrder(selectors.map((selector): Placed => [selector, order.indexOf(normal(selector))]));
}

/** An at-rule nested in a rule: its prelude ({@link normal}), what it writes itself, and the states in it. */
export interface Block {
	readonly params: string;
	readonly own: PropertyValues;
	readonly states: readonly State[];
}

/** The at-rules nested directly in `rule`, in order. */
export function blocksOf(rule: Container): Block[] {
	return (rule.nodes ?? []).flatMap((node) =>
		node.type === "atrule"
			? [{ params: normal(node.params), own: ownDeclarations(node), states: statesOf(node) }]
			: [],
	);
}

/** The prelude of the blocks forced colours apply. */
export const FORCED = "(forced-colors: active)";

/** The forced-colours blocks nested directly in `rule`, in order. */
export function forcedBlocks(rule: Container): Block[] {
	return blocksOf(rule).filter(({ params }) => params === FORCED);
}

/**
 * What forced colours paint on `rule` itself: what its forced-colours blocks
 * write, the later winning, as on the page. It throws when `rule` has none.
 */
export function forcedOf(rule: Container): PropertyValues {
	const blocks = forcedBlocks(rule);
	if (blocks.length === 0) throw new Error(`No ${FORCED} block in the rule.`);
	return Object.assign({}, ...blocks.map(({ own }) => own));
}

/** The states `rule`'s forced-colours blocks bind, in order. */
export function forcedStatesOf(rule: Container): State[] {
	return forcedBlocks(rule).flatMap(({ states }) => [...states]);
}

/** The selector a named state of the theme puts a class under, against `&`. */
export async function namedState(name: string): Promise<string> {
	const rule = topRule(await compiled(`@utility probe { @a ${name}:block; }\n.part { @a probe; }`));
	const [selector] = nestedRules(rule).keys();
	return selector ?? "";
}

/** The named states, read from the theme rather than spelled again: `&:is(…)` each. */
export const REFUSED: string = await namedState("refused");
export const CHOSEN: string = await namedState("chosen");
/** What a press needs, after the `&`: `:not(…)`. */
export const PRESSABLE: string = (await namedState("pressable")).slice(1);

/** The controls every theme imports, as the compiler reads their `@utility` blocks. */
export const SHARED = controlsTheme();

/** The body of the shared utility `name`, as written. */
export function utilityBody(name: string): string {
	const utility = SHARED.customUtilities.find((candidate) => candidate.name === name);
	if (utility === undefined) throw new Error(`The controls define no @utility ${name}.`);
	return utility.body;
}
