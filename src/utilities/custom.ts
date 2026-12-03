/**
 * Custom @utility resolution: the class a custom utility answers, and its body
 * expanded.
 *
 * The seam between the two halves of the custom utility. The index and the
 * parsed body tree are the utility layer's (custom-index.ts); expanding a
 * body's `@apply` statements is the cascade layer's (cascade/custom-body.ts),
 * which sits below this one and is handed everything it reads: the tree with
 * its classes parsed, and the resolver. The class's suffix and `/alpha` are
 * written into the expanded body after (custom-suffix.ts). That resolver is index.ts's own
 * `resolveUtility`, injected at the single resolveCustomUtility call site, so
 * the mutual recursion (custom bodies may @apply built-ins; resolveUtility
 * falls back to custom utilities) never becomes a module cycle.
 */

import { type ApplyExpansion, expandLevel } from "../cascade/custom-body.js";
import { diagnostic } from "../diagnostics.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { Report } from "../report.js";
import { matchCustomUtility, parsedBody } from "./custom-index.js";
import type { UtilityResult } from "./result.js";
import { withAlpha, withValue } from "./custom-suffix.js";
import type { resolveUtility } from "./index.js";
import { alphaModifierText } from "./modifier.js";
import { appliedUtilities } from "./applied.js";
import type { UtilityRequest } from "./parser.js";

/**
 * How deep one custom utility's `@apply` may reach through others. A chain past
 * it is cut, and reported (RI-1005), as a cycle is.
 */
export const MAX_CUSTOM_APPLY_DEPTH = 5;

/**
 * The answer of a custom body a cut in the `@apply` graph emptied: the one it
 * cut, and each one applying it that had nothing else. Such a class is defined
 * and declares nothing, so nothing reports it as unknown — what emptied it was
 * said where the graph was cut — and no surface emits a rule for it
 * (cascade/resolve-class.ts, `empty`).
 *
 * One result, read by what it is: the bodies that apply it and the built-in
 * reading under it ask `=== EMPTIED_BY_A_CUT`, so no result carries a flag only
 * this answer sets. Shared like every cached result, so nothing writes into it.
 * Every layer between a body and the classes it applies passes a result it
 * does not change back as it is — `resolveUtility` and {@link overBuiltIn} say
 * so — and a cache or transform added there has to too.
 */
const EMPTIED_BY_A_CUT: UtilityResult = Object.freeze({ declarations: [], nested: [] });

/** What resolving a custom utility reads beside the request. */
export interface CustomResolve {
	readonly theme: ResolvedTheme;
	/**
	 * The custom utilities whose bodies are being expanded around this one,
	 * outermost first.
	 */
	readonly applying: readonly string[];
	/** The resolver a body's applied classes are resolved through: index.ts's own. */
	readonly resolve: typeof resolveUtility;
	readonly report: Report;
}

/**
 * Why a body's `@apply` is cut where it stands (RI-1005): a cycle back to the
 * utility itself, or a chain past {@link MAX_CUSTOM_APPLY_DEPTH}. Null where
 * the body is expanded.
 */
function applyCut(name: string, applying: readonly string[]): string | null {
	if (applying.includes(name)) {
		return `Circular @apply in @utility "${name}". Break the cycle. The inner @apply was skipped.`;
	}
	if (applying.length >= MAX_CUSTOM_APPLY_DEPTH) {
		return `@apply recursion depth limit reached in @utility "${name}". Shorten the chain. The inner @apply was skipped.`;
	}
	return null;
}

/**
 * The custom `@utility` that answers a request, its body expanded: null when
 * the theme declares none for the class, or when the body leaves nothing to
 * emit. A body a cut in the `@apply` graph left with nothing is not that: it
 * answers {@link EMPTIED_BY_A_CUT}, with no declarations, so nothing calls it
 * unknown.
 *
 * A body that applies classes resolves them through `resolve` with itself
 * added to `applying` — a new array, so the path a caller holds is never
 * changed under it. A cycle or an over-depth chain cuts the expansion — the
 * body's own declarations still resolve — and is said here, where it is cut,
 * on every surface that expands the body.
 */
export function resolveCustomUtility(
	request: UtilityRequest,
	{ theme, applying, resolve, report }: CustomResolve,
): UtilityResult | null {
	const match = matchCustomUtility(request, theme);
	if (!match) return null;
	const { cu, substitution, modifier } = match;

	const tree = parsedBody(cu);
	const cut = tree.applies ? applyCut(cu.name, applying) : null;
	if (cut !== null) report.report(diagnostic("RI-1005", cut));
	// Whether a class the body applies came back emptied by a cut below it.
	let emptied = false;
	// The body's classes and the resolver they call back into report to `report`
	// as they are found, so everything the body raises keeps the order it was
	// raised in.
	const policy = { applying: [...applying, cu.name] };
	const expansion: ApplyExpansion | null =
		!tree.applies || cut !== null
			? null
			: {
					utility: cu.name,
					theme,
					utilities: appliedUtilities((parsed) => {
						const result = resolve(parsed, theme, report, policy);
						if (result === EMPTIED_BY_A_CUT) emptied = true;
						return result;
					}),
					report,
				};

	let level = expandLevel(tree, expansion);
	if (substitution !== null) level = withValue(level, substitution);
	if (modifier !== null) {
		const alpha = alphaModifierText(modifier, theme);
		const tinted = alpha === null ? null : withAlpha(level, alpha);
		if (tinted === null) return null;
		level = tinted;
	}

	const { declarations, nested } = level;
	if (declarations.length === 0 && nested.length === 0) {
		return cut !== null || emptied ? EMPTIED_BY_A_CUT : null;
	}
	return { declarations, nested };
}

/**
 * A custom utility's answer over the built-in reading of the same class. A
 * custom utility replaces what it declares, and only that: a body with no root
 * declarations declares nothing to replace, so the built-in's declarations stand
 * underneath its nested blocks. Without that, `@utility p-4 { &:hover { padding:
 * 2rem } }` — a body that only adds a state — left `.p-4` setting no padding at
 * all, silently. Unlike Tailwind, which emits the custom rule *beside* the
 * built-in one.
 *
 * `builtIn` is asked only for a body with no root declarations. A custom answer
 * that keeps its declarations is returned as it is, not copied.
 */
export function overBuiltIn(
	custom: UtilityResult,
	builtIn: () => UtilityResult | null,
): UtilityResult {
	if (custom.declarations.length > 0) return custom;
	const base = builtIn();
	if (base === null) return custom;
	// A body a cut in its `@apply` graph emptied declares nothing, and the
	// built-in stands whole.
	if (custom === EMPTIED_BY_A_CUT) return base;
	// A built-in that declares under a selector of its own (`nestedSelector`:
	// space-x-*, placeholder-*) has no root declarations to keep, so there is
	// nothing to stack.
	if (base.nestedSelector !== undefined) return custom;
	return { declarations: base.declarations, nested: custom.nested };
}
