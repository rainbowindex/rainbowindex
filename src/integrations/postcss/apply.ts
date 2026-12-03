/**
 * `@apply` in a stylesheet, expanded on the PostCSS tree: each statement's
 * classes resolved (`resolveAppliedClasses`) and sorted into the rules they emit
 * (`bucketAppliedClasses`, both cascade/apply.ts), then placed where the plan
 * says (`planApply`, cascade/apply-plan.ts) and printed as nodes
 * (apply-nodes.ts). What is decided here is only what the tree asks: which rule
 * an `@apply` sits in, its nesting, and where the next node of a rule goes.
 */

import postcss, { type AtRule, type ChildNode, type Root, type Rule } from "postcss";
import { parseUtility } from "../../utilities/parser.js";
import type { ParsedUtility } from "../../utilities/result.js";
import { bucketAppliedClasses, resolveAppliedClasses } from "../../cascade/apply.js";
import { resolveUtility } from "../../utilities/index.js";
import { appliedUtilities } from "../../utilities/applied.js";
import type { UtilityResult } from "../../utilities/result.js";
import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import { applyBodyClasses } from "../../directives/apply-statement.js";
import { APPLY_LIKE } from "../../directives/names.js";
import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import { BoundedMap, weakMemo } from "../../memo.js";
import { CLASS_COMPILE_MEMO_CAP } from "../../engine/class-entry.js";
import { collect, DISCARD, type Report } from "../../report.js";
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
 * What one class's utility resolved to, and what the resolvers reported on the
 * way. Everything a resolution reads is constant per theme, so a class that
 * recurs across `@apply` rules (flex, px-4, …) resolves once; the diagnostics
 * are replayed on every hit so per-occurrence diagnostics survive, and the
 * sink dedupes them.
 */
interface ResolveCacheEntry {
	readonly result: UtilityResult | null;
	readonly diagnostics: readonly Diagnostic[];
}

/**
 * Cross-rebuild @apply state, one map per theme object. The scan analysis and
 * pipeline theme memos keep the ResolvedTheme object stable across rebuilds,
 * so cached resolutions stay valid until the theme actually changes — and the
 * map dies with the old theme object. Bounded as the engine's per-class memo
 * is (engine/class-entry.ts), since an applied class is one class: its key
 * space is unbounded, its steady state the project's vocabulary.
 */
const resolveCacheFor = weakMemo(
	(_theme: ResolvedTheme) => new BoundedMap<string, ResolveCacheEntry>(CLASS_COMPILE_MEMO_CAP),
);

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

	const resolveCache = resolveCacheFor(theme);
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

		const pass: ApplyPass = { theme, report, said, groupRoots, resolveCache, cursors };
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
	readonly resolveCache: Map<string, ResolveCacheEntry>;
	/** Where each rule's next `@apply` emits, across the rounds: expansion runs in document order. */
	readonly cursors: Map<Rule, Cursor>;
}

/**
 * Expand one `@apply`: resolve its classes, sort them into the rules they
 * emit (`bucketAppliedClasses`, cascade/apply.ts, the sorting a custom
 * utility's body shares), print them where the plan places them, and take the
 * at-rule out.
 */
function expandApply(pass: ApplyPass, { atRule, classNames }: ApplyStatement): void {
	const { theme, report, said, groupRoots, resolveCache, cursors } = pass;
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
		appliedUtilities(cachedUtility(resolveCache, theme, said)),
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
	const plan = planApply(bucketAppliedClasses(resolved), {
		selector: rule.selector,
		nesting: () => {
			nesting ??= nestingOf(rule, groupRoots);
			return nesting;
		},
		groupPass: groupRoots.size > 0,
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
// Resolve
// ---------------------------------------------------------------------------

/**
 * The utility resolver a stylesheet `@apply` resolves its classes through:
 * {@link resolveUtility}, through the per-theme memo, with what it reported
 * replayed into `report` on every call. A custom utility's `@apply` body is
 * expanded — and its cycles reported — inside it.
 */
function cachedUtility(
	cache: Map<string, ResolveCacheEntry>,
	theme: ResolvedTheme,
	report: Report,
): (parsed: ParsedUtility) => UtilityResult | null {
	return (parsed) => {
		let entry = cache.get(parsed.raw);
		if (!entry) {
			const heard = collect();
			const result = resolveUtility(parsed, theme, heard);
			entry = { result, diagnostics: heard.found };
			cache.set(parsed.raw, entry);
		}
		for (const replayed of entry.diagnostics) report.report(replayed);
		return entry.result;
	};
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
