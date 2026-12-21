/**
 * Custom @utility resolution: the class a custom utility answers, its body
 * expanded, and where the `@apply` graph between bodies is cut.
 *
 * The index and the parsed body tree are custom-index.ts'; expanding a body's
 * `@apply` statements is the cascade's, which sits below this layer and is
 * handed everything it reads — the tree with its classes parsed, and a resolver
 * for them. That resolver is the dispatch's own, passed in by its caller
 * ({@link ResolveAt}), so the mutual recursion (a body applies built-ins, and
 * the dispatch asks custom utilities first) never becomes a module cycle.
 *
 * A body's applied classes are resolved at a point of the `@apply` graph, an
 * {@link ApplyPath}, and answer an {@link Outcome}: a result, nothing, or
 * {@link EMPTIED}. Both stay inside the recursion. A public entry asks from
 * {@link APPLY_ROOT} and {@link settle}s what comes back, so no caller holds a
 * path and no layer has to keep a result's identity.
 */

import { type ApplyExpansion, expandLevel } from "../cascade/custom-body.js";
import { diagnostic } from "../diagnostics.js";
import type { CustomUtility, ResolvedTheme } from "../theme/resolved-theme.js";
import type { Report } from "../report.js";
import { matchCustomUtility, parsedBody } from "./custom-index.js";
import type { ParsedUtility, UtilityRequest, UtilityResult } from "./result.js";
import { withAlpha, withValue } from "./custom-suffix.js";
import { alphaModifierText } from "./modifier.js";
import { appliedUtilities } from "./applied.js";

/**
 * How deep one custom utility's `@apply` may reach through others. A chain past
 * it is cut, and reported (RI-1005), as a cycle is.
 */
export const MAX_CUSTOM_APPLY_DEPTH = 5;

/**
 * Where a class stands in the `@apply` graph: the custom utilities whose bodies
 * are being expanded around it, outermost first. Made only here, by
 * {@link APPLY_ROOT} and {@link enterApply}, so every reader of the graph cuts
 * it by the one policy.
 *
 * A utility is held by what it is, not by its name: `@utility glow` and
 * `@utility glow-*` share the name `glow` and are two utilities, so one applying
 * the other is no cycle.
 */
export interface ApplyPath {
	readonly expanding: readonly CustomUtility[];
}

/** The path of a class nothing applies. */
export const APPLY_ROOT: ApplyPath = Object.freeze({ expanding: Object.freeze([]) });

/**
 * What entering a custom utility's body from a path finds: the path its applied
 * classes resolve at, or why the graph is cut there (RI-1005) — a cycle back to
 * a utility already being expanded, or a chain past
 * {@link MAX_CUSTOM_APPLY_DEPTH}. A cut body keeps its own declarations and
 * applies nothing.
 */
export type ApplyStep =
	| { readonly kind: "entered"; readonly path: ApplyPath }
	| { readonly kind: "cycle" }
	| { readonly kind: "tooDeep" };

const CYCLE: ApplyStep = Object.freeze({ kind: "cycle" });
const TOO_DEEP: ApplyStep = Object.freeze({ kind: "tooDeep" });

/** The one cut policy of the `@apply` graph: {@link ApplyStep}. */
export function enterApply(path: ApplyPath, cu: CustomUtility): ApplyStep {
	if (path.expanding.includes(cu)) return CYCLE;
	if (path.expanding.length >= MAX_CUSTOM_APPLY_DEPTH) return TOO_DEEP;
	return { kind: "entered", path: { expanding: [...path.expanding, cu] } };
}

/** What RI-1005 says where the graph is cut at `name`. */
function cutMessage(name: string, kind: "cycle" | "tooDeep"): string {
	return kind === "cycle"
		? `Circular @apply in @utility "${name}". Break the cycle. The inner @apply was skipped.`
		: `@apply recursion depth limit reached in @utility "${name}". Shorten the chain. The inner @apply was skipped.`;
}

/**
 * The answer of a custom body a cut in the `@apply` graph emptied: the one it
 * cut, and each one applying it that had nothing else. Such a class is defined
 * and declares nothing, so nothing reports it as unknown — what emptied it was
 * said where the graph was cut — and no surface emits a rule for it.
 */
export const EMPTIED: unique symbol = Symbol("emptied by a cut");

/**
 * What resolving a class inside the `@apply` graph answers: its result, null
 * when nothing answers it, or {@link EMPTIED}.
 */
export type Outcome = UtilityResult | null | typeof EMPTIED;

/** An {@link Outcome} as a public entry answers it: an emptied body is a result that declares nothing. */
export function settle(outcome: Outcome): UtilityResult | null {
	return outcome === EMPTIED ? { declarations: [], nested: [] } : outcome;
}

/**
 * What one resolution reads beside the class, built once where a class enters
 * ({@link resolveUtility}) and handed down whole: the theme it resolves
 * against, the report what it finds is said to, and where it stands in the
 * `@apply` graph — or null, for the built-ins alone, as if the theme declared
 * no custom utility.
 */
export interface Resolution {
	readonly theme: ResolvedTheme;
	readonly report: Report;
	readonly at: ApplyPath | null;
}

/** A resolution inside the `@apply` graph: one a custom utility's body is expanded in. */
export type GraphResolution = Resolution & { readonly at: ApplyPath };

/** The dispatch's resolver, asked for a class a body applies. */
export type ResolveAt = (request: ParsedUtility, resolution: GraphResolution) => Outcome;

/**
 * The custom `@utility` that answers a request, its body expanded: null when
 * the theme declares none for the class, or when the body leaves nothing to
 * emit, and {@link EMPTIED} when what left it nothing was a cut in the `@apply`
 * graph.
 *
 * A body that applies classes enters the graph from `path` ({@link enterApply})
 * and resolves them at the path that returns. Where the graph is cut, the
 * body's own declarations still resolve, and the cut is said here, on every
 * surface that expands the body.
 */
export function resolveCustomUtility(
	request: UtilityRequest,
	resolution: GraphResolution,
	resolve: ResolveAt,
): UtilityResult | typeof EMPTIED | null {
	const { theme, report, at: path } = resolution;
	const match = matchCustomUtility(request, theme);
	if (!match) return null;
	const { cu, substitution, modifier } = match;

	const tree = parsedBody(cu);
	const step = tree.applies ? enterApply(path, cu) : null;
	if (step !== null && step.kind !== "entered") {
		report.report(diagnostic("RI-1005", cutMessage(cu.name, step.kind)));
	}
	const inner = step?.kind === "entered" ? step.path : null;
	// Whether a class the body applies came back emptied by a cut below it.
	let emptied = false;
	// The body's classes and the resolver they call back into report to `report`
	// as they are found, so everything the body raises keeps the order it was
	// raised in.
	const expansion: ApplyExpansion | null =
		inner === null
			? null
			: {
					utility: cu.name,
					theme,
					utilities: appliedUtilities((parsed) => {
						const outcome = resolve(parsed, { theme, report, at: inner });
						if (outcome === EMPTIED) emptied = true;
						return settle(outcome);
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
		return (step !== null && inner === null) || emptied ? EMPTIED : null;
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
 * A body a cut emptied declares nothing, and the built-in stands whole.
 * `builtIn` is asked only for a body with no root declarations.
 */
export function overBuiltIn(
	custom: UtilityResult | typeof EMPTIED,
	builtIn: () => UtilityResult | null,
): Outcome {
	if (custom === EMPTIED) return builtIn() ?? EMPTIED;
	if (custom.declarations.length > 0) return custom;
	const base = builtIn();
	if (base === null) return custom;
	// A built-in that declares under a selector of its own (`nestedSelector`:
	// space-x-*, placeholder-*) has no root declarations to keep, so there is
	// nothing to stack.
	if (base.nestedSelector !== undefined) return custom;
	return { declarations: base.declarations, nested: custom.nested };
}
