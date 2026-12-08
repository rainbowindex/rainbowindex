/**
 * `@apply` in a stylesheet, expanded on the PostCSS tree: each statement's
 * classes resolved (`resolveAppliedClasses`, cascade/apply.ts), then sorted
 * into the rules they emit and placed by the plan (`planApply`,
 * cascade/apply-plan.ts), and printed as nodes (apply-nodes.ts). What is
 * decided here is only what the tree asks: which rule an `@apply` sits in, its
 * nesting, and where the next node of a rule goes.
 */

import postcss, { type AtRule, type ChildNode, type Root, type Rule } from "postcss";
import { parseUtility } from "../../utilities/parser.js";
import { resolveAppliedClasses } from "../../cascade/apply.js";
import { appliedMemo } from "../../utilities/applied-memo.js";
import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import { applyBodyClasses } from "../../directives/apply-statement.js";
import { APPLY_LIKE } from "../../directives/names.js";
import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import { DISCARD, type Report } from "../../report.js";
import { type Nesting, type PlacedBlock, planApply } from "../../cascade/apply-plan.js";
import { applySource, contentNodes, declNode } from "./apply-nodes.js";
import { isRule, nestingOf } from "./apply-nesting.js";

// The limits on a stylesheet's `@apply`, which this pass alone expands.

/** How many rounds of expansion a stylesheet gets: a class can apply classes of its own. */
const MAX_APPLY_DEPTH = 5;

/** How many classes one `@apply` may hold. */
const MAX_APPLY_CLASSES = 500;

/** RI-1006 for an `@apply` that is not inside a rule. */
function applyOutsideRule(): Diagnostic {
	return diagnostic("RI-1006", "@apply must be used inside a CSS rule, not at the top level.");
}

/** RI-1006 for an `@apply` of more than {@link MAX_APPLY_CLASSES} classes. */
function applyTooManyClasses(count: number): Diagnostic {
	return diagnostic(
		"RI-1006",
		`@apply contains ${count} classes (limit: ${MAX_APPLY_CLASSES}). Split into multiple @apply directives or reduce class count.`,
	);
}

/** RI-1006 for the `@apply`s still standing after {@link MAX_APPLY_DEPTH} rounds. */
function applyDepthReached(remaining: number): Diagnostic {
	return diagnostic(
		"RI-1006",
		`@apply recursion depth limit reached (${MAX_APPLY_DEPTH}). ${remaining} remaining @apply directive(s) won't be expanded. Shorten the chain.`,
	);
}

/**
 * How many applied classes the expansion keeps resolved per theme: well above
 * the classes a project's stylesheets apply, so only pathological input
 * reaches it.
 */
const APPLIED_MEMO_CAP = 50_000;

/** The utilities a stylesheet's `@apply` resolves its classes through: each class once per theme. */
const memoizedUtilities = appliedMemo(APPLIED_MEMO_CAP);

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

/** What {@link processApply} is told about the `@apply`s it expands. */
export interface ApplyOptions {
	/** What a diagnostic about the file names it by: PostCSS's `from`, unset for a stylesheet with no path. */
	readonly cssPath: string | undefined;
	/**
	 * Whether the compile already read and resolved every `@apply` written in
	 * `root`, and reported what that raised (compile/render.ts): an entry's
	 * does. Then the expansion resolves them again only for the declarations it
	 * writes, and says only what it alone sees — an `@apply` outside a rule,
	 * too many classes, rounds past the depth — so no warning reaches the build
	 * twice, nor rests on two readers using one set of words.
	 */
	readonly resolved?: boolean;
}

/**
 * Expand every `@apply` in `root` against `theme`, in place, reporting what
 * the expansion finds — up to {@link MAX_APPLY_DEPTH} rounds, since a class
 * can apply classes of its own.
 */
export function processApply(
	root: Root,
	theme: ResolvedTheme,
	report: Report,
	{ cssPath, resolved = false }: ApplyOptions,
): void {
	// Normalize @apply aliases before processing.
	root.walkAtRules((atRule) => {
		if (APPLY_LIKE.has(atRule.name)) atRule.name = "apply";
	});

	const cursors = new Map<Rule, Cursor>();

	for (let depth = 0; depth < MAX_APPLY_DEPTH; depth++) {
		// One walk collects the statements, their expanded class lists, and the
		// group roots (`@apply group`) — re-collected each iteration so dynamically
		// generated roots from prior expansions are detected.
		const statements: ApplyStatement[] = [];
		const groupRoots = new Set<Rule>();
		// The first round's statements are the ones written in `root`.
		const said = resolved && depth === 0 ? DISCARD : report;
		root.walkAtRules("apply", (atRule) => {
			// Read the one way every reader of an `@apply` body reads it, groups
			// expanded, so this pass and the text surfaces cannot split a list two ways.
			const classNames = applyBodyClasses(atRule.params, said, cssPath);
			statements.push({ atRule, classNames });
			if (classNames.includes("group") && isRule(atRule.parent)) groupRoots.add(atRule.parent);
		});

		if (statements.length === 0) break;

		const pass: ApplyPass = { theme, report, said, groupRoots, cursors };
		for (const statement of statements) expandApply(pass, statement);
	}

	let remaining = 0;
	root.walkAtRules("apply", (atRule) => {
		remaining++;
		atRule.remove();
	});
	if (remaining > 0) report.report(applyDepthReached(remaining));
}

/** One `@apply`, and its class list as the pass's collection walk expanded it. */
interface ApplyStatement {
	readonly atRule: AtRule;
	readonly classNames: readonly string[];
}

/** What every `@apply` of one round of a {@link processApply} reads. */
interface ApplyPass {
	readonly theme: ResolvedTheme;
	/** Where what only the expansion sees is reported. */
	readonly report: Report;
	/** Where resolving the classes reports: {@link report}, or nowhere when the compile already did. */
	readonly said: Report;
	readonly groupRoots: ReadonlySet<Rule>;
	/** Where each rule's next `@apply` emits, across the rounds: expansion runs in document order. */
	readonly cursors: Map<Rule, Cursor>;
}

/**
 * Expand one `@apply`: resolve its classes, print them where the plan sorts and
 * places them (`planApply`), and take the at-rule out.
 */
function expandApply(pass: ApplyPass, { atRule, classNames }: ApplyStatement): void {
	const { theme, report, said, groupRoots, cursors } = pass;
	const rule = atRule.parent;
	if (!isRule(rule)) {
		report.report(applyOutsideRule());
		atRule.remove();
		return;
	}
	const container = rule.parent;
	if (!container) {
		atRule.remove();
		return;
	}
	if (classNames.length > MAX_APPLY_CLASSES) {
		report.report(applyTooManyClasses(classNames.length));
		atRule.remove();
		return;
	}

	const { applied: resolved } = resolveAppliedClasses(
		classNames.map((className) => parseUtility(className)),
		theme,
		memoizedUtilities(theme, said),
		null,
		said,
	);
	let cursor = cursors.get(rule);
	if (cursor === undefined) {
		cursor = cursorBeside(rule, container);
		cursors.set(rule, cursor);
	}
	// The rule's nesting is read once, and only where a rule emitted at the
	// document root needs it.
	let nesting: Nesting | null = null;
	const plan = planApply(resolved, {
		selector: rule.selector,
		nesting: () => {
			nesting ??= nestingOf(rule, groupRoots);
			return nesting;
		},
		atRoot: cursor.atRoot,
	});
	for (const node of contentNodes(plan.inPlace, atRule)) atRule.before(node);
	for (const placed of plan.beside) {
		for (const node of blockNodes(placed, rule, atRule)) cursor.place(node, placed.atRoot);
	}
	cursor.atRoot = plan.atRoot;
	atRule.remove();
}

// ---------------------------------------------------------------------------
// Print
// ---------------------------------------------------------------------------

/**
 * Where a rule's `@apply`s put the nodes they emit beside it: after the last one
 * an earlier `@apply` of that rule emitted, or at the document root, as the plan
 * says ({@link PlacedBlock}). `atRoot` is the plan's, kept per rule across the
 * rounds, since expansion runs in document order.
 */
interface Cursor {
	atRoot: boolean;
	place(node: ChildNode, atRoot: boolean): void;
}

function cursorBeside(rule: Rule, container: NonNullable<Rule["parent"]>): Cursor {
	let after: ChildNode = rule;
	return {
		atRoot: false,
		place(node, atRoot) {
			if (atRoot) {
				container.root().append(node);
			} else {
				container.insertAfter(after, node);
				after = node;
			}
		},
	};
}

/**
 * The nodes for one block the plan placed beside `rule`. A custom utility's
 * child-selector rule maps to the rule it stands beside, its declarations to the
 * `@apply`; a variant's content maps to the `@apply` throughout.
 */
function blockNodes({ block }: PlacedBlock, rule: Rule, atRule: AtRule): ChildNode[] {
	if (block.kind === "content") return contentNodes(block.content, atRule);
	const built = applySource(postcss.rule({ selector: block.selector }), rule);
	for (const decl of block.declarations) built.append(declNode(decl, atRule));
	return [built];
}
