/**
 * What each custom `@utility` claims for the merge: the properties its root
 * declares and what the classes its root applies claim, or a deferral to the
 * built-in family standing under it ({@link UtilityClaim}).
 *
 * Root-level only. Nested blocks style descendants or other states, so their
 * properties must not make the utility conflict with same-property classes on
 * the element itself: a custom utility that rings a child on focus does not
 * conflict with `ring-*`. An applied class with a variant is the same case:
 * `@apply hover:bg-brand` emits `&:hover { … }`.
 */

import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { resolvePropsWith } from "../merge/resolve.js";
import { type CompilationSnapshot, DEFER, type UtilityClaim } from "../merge/snapshot.js";
import { weakMemo } from "../memo.js";
import { APPLY_ROOT, type ApplyPath, type ApplyStep, enterApply } from "../utilities/custom.js";
import { matchCustomUtility, parsedBody } from "../utilities/custom-index.js";
import { resolveUtility } from "../utilities/index.js";
import { parseUtility } from "../utilities/parser.js";
import type { ParsedUtility } from "../utilities/result.js";
import { customUtilitySpellings } from "../utilities/custom-probes.js";
import { DISCARD } from "../report.js";
import { isCustomPropertyName } from "../css/names.js";

/** One custom `@utility` as the theme holds it. */
type CustomUtility = ResolvedTheme["customUtilities"][number];

/** What a custom utility's root says, read off its parsed body. */
interface RootInfo {
	/** The real properties it declares, each once. */
	readonly properties: readonly string[];
	/** The custom properties it declares, each once. */
	readonly customProperties: readonly string[];
	/** The classes it applies with no variant. */
	readonly applied: readonly ParsedUtility[];
}

const rootInfoOf = weakMemo((utility: CustomUtility): RootInfo => {
	const seen = new Set<string>();
	const properties: string[] = [];
	const customProperties: string[] = [];
	const applied: ParsedUtility[] = [];
	for (const statement of parsedBody(utility).statements) {
		if (statement.kind === "apply") {
			applied.push(...statement.classes.filter((parsed) => parsed.variants.length === 0));
			continue;
		}
		const { property } = statement.declaration;
		if (seen.has(property)) continue;
		seen.add(property);
		(isCustomPropertyName(property) ? customProperties : properties).push(property);
	}
	return { properties, customProperties, applied };
});

/**
 * Whether a nested-only custom `@utility` leaves a built-in rule standing under
 * it, the condition `resolveUtility` applies per class: the built-ins answer the
 * class, and they declare on the element rather than under a selector of their
 * own. `space-x-*` and `placeholder-*` declare under one, so resolveUtility
 * drops their declarations instead of stacking them and the class claims
 * nothing. `null` when the built-ins do not answer the class at all.
 *
 * Asked of the resolver, under `builtinsOnly` so the utility under test does not
 * answer its own question, and of the theme itself so every cache the resolvers
 * key by the theme object stays at one entry per theme.
 */
function builtInStandsUnder(cls: string, theme: ResolvedTheme): boolean | null {
	const base = resolveUtility(parseUtility(cls), theme, DISCARD, { builtinsOnly: true });
	if (base === null) return null;
	return base.nestedSelector === undefined && base.declarations.length > 0;
}

/** {@link builtInStandsUnder} for the family a nested-only `@utility <root>-*`
 *  answers: the first probe spelling the built-ins answer decides. */
function builtInFamilyStandsUnder(root: string, theme: ResolvedTheme): boolean {
	for (const cls of customUtilitySpellings(root, true)) {
		const stands = builtInStandsUnder(cls, theme);
		if (stands !== null) return stands;
	}
	return false;
}

/** What a class a custom utility's root applies claims ({@link customClaims}). */
type AppliedClaim = (parsed: ParsedUtility) => readonly string[];

/**
 * One utility's claim, with `appliedClaim` answering for the classes it applies.
 *
 * A body that declares a custom property beside a real one has written a slot
 * the real property reads, as the preset's `inset-shadow-sm` declares
 * `--ri-inset-shadow` and `box-shadow`, so only the real property is the claim.
 * A body of nothing but custom properties has no such property, and those slots
 * are what it claims.
 *
 * A body with no root declarations replaces nothing at the root, so the
 * built-in's declarations stand under its nested blocks (resolveUtility), and
 * which properties those are depends on the class: the claim defers to the
 * built-in's. With nothing standing under them the class sets nothing, and an
 * empty claim keeps `@utility bg-noise { &::before { … } }` from reading as a
 * `bg` the merge may drop a colour for.
 */
function customUtilityClaim(
	cu: CustomUtility,
	theme: ResolvedTheme,
	appliedClaim: AppliedClaim,
): UtilityClaim {
	const { customProperties, ...root } = rootInfoOf(cu);
	const properties = new Set(root.properties);
	for (const parsed of root.applied) {
		for (const property of appliedClaim(parsed)) properties.add(property);
	}
	if (properties.size > 0) return { kind: "props", props: [...properties] };
	if (customProperties.length > 0) return { kind: "props", props: [...customProperties] };
	const stands = cu.functional
		? builtInFamilyStandsUnder(cu.name, theme)
		: builtInStandsUnder(cu.name, theme) === true;
	return stands ? DEFER : { kind: "props", props: [] };
}

/** What the classes of a body the resolver cuts claim: it expands none of them. */
const NOTHING_APPLIED: AppliedClaim = () => [];

/**
 * Every custom `@utility`'s claim under one theme.
 *
 * A class the root applies claims what `ri()` claims for it, the project's claim
 * or the built-in's, and not the declarations it expands to. The built-in claims
 * differ from those declarations on purpose, each difference with its reason
 * (scripts/generate-claims.mjs): an outline width does not claim the style slot
 * it reads, a space between claims the children's margins. A class this theme
 * emits nothing for claims nothing, whatever a table says of its name.
 *
 * The walk enters each body by the resolver's own cut policy ({@link enterApply}),
 * so a claim agrees with the emitted CSS where the resolver cuts: a utility met
 * again is a cycle, whose class adds nothing, and a body past the depth the
 * resolver allows keeps its own declarations and applies nothing. Both cuts
 * bound the walk.
 *
 * `builtins` is the snapshot of the theme's names with no project claim in it:
 * the built-in claims, read with this theme's colours and sizes.
 */
export function customClaims(
	theme: ResolvedTheme,
	builtins: CompilationSnapshot,
): (cu: CustomUtility) => UtilityClaim {
	const emits = weakMemo(
		(parsed: ParsedUtility) => resolveUtility(parsed, theme, DISCARD) !== null,
	);
	/** What a class applied at `path` claims. */
	const appliedAt =
		(path: ApplyPath): AppliedClaim =>
		(parsed) => {
			if (!emits(parsed)) return [];
			const match = matchCustomUtility(parsed, theme);
			if (match !== null) {
				const step = enterApply(path, match.cu);
				if (step.kind === "cycle") return [];
				const claim = claimAt(match.cu, step);
				if (claim.kind === "props") return claim.props;
			}
			return resolvePropsWith(parsed.base, builtins);
		};
	/** `cu`'s claim, its body entered by `step`: a cut body applies nothing. */
	const claimAt = (cu: CustomUtility, step: ApplyStep): UtilityClaim =>
		customUtilityClaim(cu, theme, step.kind === "entered" ? appliedAt(step.path) : NOTHING_APPLIED);
	return (cu) => claimAt(cu, enterApply(APPLY_ROOT, cu));
}
