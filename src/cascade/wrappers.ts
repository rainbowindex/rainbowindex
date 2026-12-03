/**
 * The variant wrapper — what a resolved variant puts around a rule — the fold
 * that applies a stack of them to a selector, and the placement of a class's
 * output under the branch that fold produces.
 *
 * A wrapper's selector is a template written against `&`, whatever put it
 * there: `hover` is `&:hover`, `group-hover` is `.group:hover &`, an arbitrary
 * `[&_p]` is `& p`. There is no second, suffix-only form to choose between, so
 * nothing downstream has to read a wrapper's text to learn what it is: what a
 * variant is — a state of the element, a test on a group marker, an at-rule —
 * is its {@link VariantWrapper} form.
 */

import type { DeclarationTree } from "../utilities/result.js";
import {
	hasNestingSelector,
	splitSelectorList,
	stylesSubject,
} from "../vocabulary/selector-text.js";
import { fillTemplate, isSelectorList } from "./selectors.js";
import type { VariantOrder } from "./ordering.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * What a variant puts around a rule, by form. Every selector is a template
 * written against `&`: every `&` that is not text — outside a quoted string,
 * and not escaped — stands for the selector the wrapper is applied to.
 * `&:hover`, `.group:hover &`, `:is(& > *)`.
 */
export type VariantWrapper =
	/**
	 * A state of the element and nothing else — `:hover`, `[data-open]`,
	 * `:is([open], :popover-open, :open)` — with `selector` `&` followed by it.
	 *
	 * This is what `group-`, `peer-`, `in-`, `has-` and `not-` compound: each
	 * puts the state on a subject of its own. A wrapper of any other form does
	 * not compound, and each reason is a selector that would mean something else
	 * once moved: an `&` somewhere other than the front (`*` is `:is(& > *)`,
	 * `dark` under a selector strategy is `:where(.dark, .dark *) &`) is a
	 * position in the tree rather than a state; a combinator after it (`& p`,
	 * `& > div`) describes another element; a selector list (`&.a, &.b`) would
	 * give the new subject to its first branch only; and an at-rule,
	 * `@starting-style` or an alternate is a condition no selector can hold.
	 * Every one of those matches what Tailwind 4.3.3 refuses to compound. A
	 * pseudo-element has a state here, since `::before` is all it says about the
	 * element, and the families refuse it themselves (variants/families.ts).
	 */
	| { readonly kind: "state"; readonly selector: string; readonly state: string }
	/**
	 * A selector that is no state of the element, and — for a `group-`/`peer-`
	 * variant — what it tests on its marker, for a surface that re-anchors it.
	 */
	| { readonly kind: "selector"; readonly selector: string; readonly relational?: RelationalTest }
	/** An at-rule around the rule ("@media (min-width: 640px)"), and the selector a `@custom` states inside it. */
	| { readonly kind: "at-rule"; readonly atRule: string; readonly selector?: string }
	/** The rule inside `@starting-style`, under no selector. */
	| { readonly kind: "starting-style" }
	/**
	 * A selector with a second form in the *media* world — see
	 * {@link applyVariantWrappers}.
	 *
	 * Some conditions cannot be written as one rule. `dark:` under the
	 * `appearance` strategy applies when `html[data-appearance="dark"]` is set,
	 * and *separately* when the OS prefers dark and no attribute has overridden
	 * it — a selector and a media query, which no single selector can join.
	 * `alternate` holds the second of those; `selector` the first.
	 *
	 * It is NOT an alternative that multiplies out. Every wrapper in a stack is
	 * in the same world, so a stack emits two branches whether it carries one
	 * such variant or six.
	 */
	| { readonly kind: "alternate"; readonly selector: string; readonly alternate: VariantWrapper };

/** The selector template a wrapper applies, if it applies one. */
function templateOf(wrapper: VariantWrapper): string | undefined {
	return wrapper.kind === "starting-style" ? undefined : wrapper.selector;
}

/**
 * Whether a wrapper leaves the rule on the element the class is written on. An
 * at-rule and `@starting-style` wrap the rule where it is; a selector keeps it
 * there when it styles the subject (vocabulary/selector-text.ts,
 * `stylesSubject`), which `*`'s `:is(& > *)` and a pseudo-element's `&::before`
 * do not. `ri()` keeps a variant that moves the rule in its place in a stack
 * (merge/variants.ts), and reads a `@custom` one from the theme's snapshot,
 * which asks this (engine/theme-snapshot.ts).
 */
export function keepsTheElement(wrapper: VariantWrapper): boolean {
	switch (wrapper.kind) {
		case "starting-style":
			return true;
		case "at-rule":
			return wrapper.selector === undefined || stylesSubject(wrapper.selector);
		case "alternate":
			return stylesSubject(wrapper.selector) && keepsTheElement(wrapper.alternate);
		default:
			return stylesSubject(wrapper.selector);
	}
}

/** A variant resolved: the wrapper it puts around a rule, and where that rule goes. */
export interface ResolvedVariant {
	readonly wrapper: VariantWrapper;
	/** The rule's place in the variant order (cascade/ordering.ts). */
	readonly order: VariantOrder;
}

/**
 * What a `group-`/`peer-` variant says about its marker, for the `@apply`
 * surface that puts a concrete ancestor where the marker class stands
 * (integrations/postcss/apply.ts). Present when the selector opens with the
 * marker, which is every spelling but a bracket naming it elsewhere
 * (`group-[.dark_&]`), where there is no one state to move.
 */
export interface RelationalTest {
	readonly kind: "group" | "peer";
	/** The marker's name — `item` for `group-hover/item` — or null for the bare marker. */
	readonly name: string | null;
	/** What follows the marker in the selector: `:hover`, `:is(.x)`, `.foo`. */
	readonly state: string;
}

// ---------------------------------------------------------------------------
// Constructors
// ---------------------------------------------------------------------------
// Every variant resolver builds its wrapper here, one constructor per form, so
// the invariants of {@link VariantWrapper} are kept in one place: a wrapper is
// a state exactly when its selector is `&` followed by it and it compounds. The
// one wrapper built elsewhere is the plain selector `planApply`
// (cascade/apply-plan.ts) fills a child selector with, which no resolver
// returns.

/** A wrapper that is nothing but a state of the element. */
export function stateWrapper(state: string): VariantWrapper {
	return { kind: "state", selector: `&${state}`, state };
}

/** A wrapper that is an at-rule around the rule and nothing else: a width, a media query, `supports-*`. */
export function atRuleWrapper(atRule: string): VariantWrapper {
	return { kind: "at-rule", atRule };
}

/** `starting:`'s wrapper: the rule inside `@starting-style`, under no selector. */
export const STARTING_STYLE_WRAPPER: VariantWrapper = Object.freeze({ kind: "starting-style" });

/**
 * A wrapper for a selector under an at-rule, as a `@custom` declaration writes
 * the two together: the selector placed as {@link authoredSelector} places it,
 * and never a state, since an at-rule is a condition no selector can hold.
 */
export function selectorUnderAtRule(selector: string, atRule: string): VariantWrapper {
	return {
		kind: "at-rule",
		atRule,
		selector: hasNestingSelector(selector) ? selector : `&${selector}`,
	};
}

/**
 * A `group-`/`peer-` wrapper: a selector written against `&` that names no
 * state of the element, and what it tests on its marker when it opens with
 * one ({@link RelationalTest}), or null when it does not.
 */
export function relationalWrapper(selector: string, test: RelationalTest | null): VariantWrapper {
	return test === null
		? { kind: "selector", selector }
		: { kind: "selector", selector, relational: test };
}

/**
 * A wrapper with a second form in the media world (an `alternate` {@link VariantWrapper}),
 * neither form a state: a condition settled in two places compounds in neither.
 */
export function withAlternate(selector: string, alternate: VariantWrapper): VariantWrapper {
	return { kind: "alternate", selector, alternate };
}

/** Whether a wrapper is an at-rule and nothing else: what `not-` can negate. */
export function isBareAtRule(
	wrapper: VariantWrapper,
): wrapper is VariantWrapper & { readonly kind: "at-rule" } {
	return wrapper.kind === "at-rule" && wrapper.selector === undefined;
}

/**
 * An at-rule's text form, `@media (width >= 40rem)`, split into its name — the
 * identifier after the `@`, as CSS and PostCSS name it — and the params after
 * the first space, `""` when there are none. A wrapper's
 * at-rule and a custom utility's nested `@media` are both
 * written this way, and the `not-` family and the PostCSS `@apply` emitter both
 * take it apart here.
 */
export function atRuleParts(text: string): { name: string; params: string } {
	const space = text.indexOf(" ");
	if (space === -1) return { name: text.slice(1), params: "" };
	return { name: text.slice(1, space), params: text.slice(space + 1) };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
// A template is selector text, and read where all of it is
// (vocabulary/selector-text.ts): which `&`s are the nesting selector, where a
// list splits, and how a subject fills a template.

/** An `&` the selector opens with, followed by a state of it: `:`, `.`, `#` or `[`. */
const SUBJECT_STATE_RE = /^&[:.#[]/;

/**
 * The state a selector written against `&` says about the element, when that is
 * all it says — see the `state` {@link VariantWrapper} for what it rules out.
 */
function subjectState(selector: string): string | undefined {
	if (!SUBJECT_STATE_RE.test(selector)) return undefined;
	const state = selector.slice(1);
	return hasNestingSelector(state) || isSelectorList(state) ? undefined : state;
}

/**
 * A wrapper for a whole selector — a fixed one that places its own `&`, an
 * arbitrary `[&…]`, a `@custom` one. With an `&` it is a template as written,
 * and a state only in the shape the `state` {@link VariantWrapper} describes; without
 * one it is what follows the element (`@custom thing (.foo)` is `&.foo`), which
 * the resolver has always compounded however it is spelled. An `&` inside a
 * quoted string is text and places nothing, so `([data-x="a&b"])` follows the
 * element too.
 */
export function authoredSelector(selector: string): VariantWrapper {
	if (!hasNestingSelector(selector)) return stateWrapper(selector);
	const state = subjectState(selector);
	return state === undefined ? { kind: "selector", selector } : { kind: "state", selector, state };
}

// ---------------------------------------------------------------------------
// Variant application
// ---------------------------------------------------------------------------

/** Result of folding a wrapper stack over a base selector. */
export interface AppliedVariants {
	/** The wrapped selector (comma-joined when a wrapper fans out branches). */
	selector: string;
	/** At-rules to nest around the rule, outermost first (wrapper order). */
	atRules: string[];
	/** Whether any wrapper demands an @starting-style block. */
	startingStyle: boolean;
}

/**
 * The world in which a variant's `alternate` form applies — the OS preference
 * where no attribute overrode it. World 0 is the document's own attribute.
 */
const MEDIA_WORLD = 1;

/** Fold one wrapper onto one partially-applied branch, returning a new branch. */
function applyOneWrapper(applied: AppliedVariants, w: VariantWrapper): AppliedVariants {
	const template = templateOf(w);
	return {
		selector: template
			? splitSelectorList(applied.selector)
					.map((branch) => fillTemplate(template, branch))
					.join(", ")
			: applied.selector,
		atRules: w.kind === "at-rule" ? [...applied.atRules, w.atRule] : applied.atRules,
		startingStyle: applied.startingStyle || w.kind === "starting-style",
	};
}

/**
 * Fold a stack of variant wrappers over a base selector: the selector
 * templates, the at-rules outermost first, and whether `@starting-style` holds
 * the rule. Every surface that compiles a class folds its variants here and
 * places the class's output under each branch with {@link placeUnderBranch} —
 * a class in markup (engine/index.ts), a stylesheet `@apply`
 * (integrations/postcss/apply.ts) and a custom utility's applied classes
 * (cascade/custom-body.ts) — so what a variant does to a rule is decided once.
 *
 * A template applies per branch of the accumulated selector: when an earlier
 * wrapper produced a comma-bearing selector (e.g. a custom variant like
 * `(&:hover, &:focus)`), a later one lands on every branch rather than only the
 * last one.
 *
 * ## Worlds
 *
 * A wrapper carrying an {@link VariantWrapper.alternate} has two forms because
 * the condition it describes is settled in two different places: by an
 * attribute in the document, or by the OS preference where no attribute
 * overrode it. Those are the two *worlds*, and a stack is evaluated once in
 * each — never per wrapper.
 *
 * That distinction is the whole point. Folding per wrapper cross-products, so
 * `dark:dark:` would emit four rules instead of two; the two extra ask for an
 * `html` nested inside an `html` and match nothing, and the cost is 2^n in the
 * number of such variants a stack contains. Worlds are a property of the page,
 * not of the variant, so every wrapper in one stack reads the same one.
 */
export function applyVariantWrappers(
	baseSelector: string,
	wrappers: readonly VariantWrapper[],
): AppliedVariants[] {
	// The second world exists only if something in the stack distinguishes it,
	// which is the overwhelmingly common case of one branch.
	const worlds = wrappers.some((w) => w.kind === "alternate") ? 2 : 1;
	const out: AppliedVariants[] = [];
	for (let world = 0; world < worlds; world++) {
		let branch: AppliedVariants = { selector: baseSelector, atRules: [], startingStyle: false };
		for (const w of wrappers) {
			branch = applyOneWrapper(
				branch,
				world === MEDIA_WORLD && w.kind === "alternate" ? w.alternate : w,
			);
		}
		out.push(branch);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

/** The block `starting:` puts a class's output in. */
const STARTING_STYLE = "@starting-style";

/** The branch of a class with no variant, where it is applied: it wraps in nothing. */
export const IN_PLACE: AppliedVariants = { selector: "&", atRules: [], startingStyle: false };

/**
 * A class's output placed under one branch of its variants, the layout each
 * surface only prints: the engine as rule text
 * (engine/rule-printer.ts), a stylesheet `@apply` as PostCSS nodes
 * (integrations/postcss/apply-nodes.ts), a custom utility's body as the blocks
 * of its own level (cascade/custom-body.ts).
 *
 * Outermost first: the branch's at-rules, its selector, `@starting-style`, then
 * the child selector a built-in declares under (`nestedSelector`: space-*,
 * divide-*, placeholder-*), and inside all of them the declarations and the
 * nested blocks together. Every one of those comes out a nested block, so a
 * printer of this layout reads a single nesting form and never
 * `nestedSelector` itself. A stylesheet `@apply` places a child selector with
 * no variant apart from this, as a rule of its own beside the `@apply`'s rule
 * (`planApply`, cascade/apply-plan.ts).
 *
 * `@starting-style` holds everything the class emits, its nested blocks too:
 * `starting:` names the style the element starts from, and a block a custom
 * utility nests is part of that style like its declarations are.
 *
 * A selector of `&` is the rule the class lands in — a custom utility's level,
 * the stylesheet rule an `@apply` stands in — and wraps nothing, so a class
 * with no variant and no child selector leaves its declarations at that level.
 *
 * The arrays are new, so a level may substitute into them in place; the
 * declarations and the result's own nested blocks are shared.
 */
export function placeUnderBranch(
	result: DeclarationTree & { readonly nestedSelector?: string },
	branch: AppliedVariants,
): DeclarationTree {
	const wrap = (selector: string, inner: DeclarationTree): DeclarationTree => ({
		declarations: [],
		nested: [{ selector, declarations: inner.declarations, nested: inner.nested }],
	});
	let content: DeclarationTree = {
		declarations: [...result.declarations],
		nested: [...result.nested],
	};
	if (result.nestedSelector !== undefined) content = wrap(result.nestedSelector, content);
	if (branch.startingStyle) content = wrap(STARTING_STYLE, content);
	if (branch.selector !== "&") content = wrap(branch.selector, content);
	for (let i = branch.atRules.length - 1; i >= 0; i--) content = wrap(branch.atRules[i], content);
	return content;
}
