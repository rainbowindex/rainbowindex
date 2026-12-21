/**
 * A claim read back as the property it names, and a class read both ways: what
 * it emits and what `ri()` claims for it.
 *
 * The claim tables write a property claimed under a merge family as
 * `~family:property` (`namespacedClaim`, merge/claim-codec.ts);
 * {@link claimedProperty} reads the property back with the codec's own reader.
 *
 * "Emits" is the class's top-level declarations (`ResolvedUtility.order`): what
 * a claim stands for, since a nested block styles another element. A class that
 * emits nothing must claim nothing, or `ri()` keeps it and drops the class
 * beside it that styles the element; {@link phantomClaim} is that rule, written
 * once for every suite that sweeps a set of classes for it.
 */

import { readNamespacedClaim } from "../../src/merge/claim-codec.js";
import { claimsFor } from "../helpers/engine/merge.js";
import { resolveClass } from "../helpers/engine/resolve.js";
import { asTheme, type ThemeSource } from "../helpers/engine/theme.js";

/**
 * The CSS property a claim names: the claim itself, or what follows its
 * `~family:` namespace, which partitions the merge key and is no part of the
 * property.
 */
export function claimedProperty(claim: string): string {
	return readNamespacedClaim(claim).property;
}

/** The properties `cls`'s top-level declarations set under `theme`, in order, repeats kept. */
export function emitsOf(cls: string, theme: ThemeSource = ""): readonly string[] {
	return resolveClass(cls, asTheme(theme)).order;
}

/** One class, read both ways. */
export interface ClassReading {
	/** What it emits ({@link emitsOf}). */
	readonly emits: readonly string[];
	/** What `ri()` claims for it. */
	readonly claims: readonly string[];
}

/**
 * What `cls` emits under `theme` and what `ri()` claims for it there. A sweep
 * over many classes hands in the theme's claim reader (`claimsFor(theme)`), so
 * the snapshot is built once.
 */
export function readClass(
	cls: string,
	theme: ThemeSource = "",
	claims?: (cls: string) => readonly string[],
): ClassReading {
	const resolved = asTheme(theme);
	return { emits: emitsOf(cls, resolved), claims: (claims ?? claimsFor(resolved))(cls) };
}

/**
 * Where `cls` breaks "a class that emits nothing claims nothing", what it says:
 * `-inset-auto emits nothing, claims [inset]`. Null where it holds.
 */
export function phantomClaim(cls: string, { emits, claims }: ClassReading): string | null {
	return emits.length === 0 && claims.length > 0
		? `${cls} emits nothing, claims [${claims.join(", ")}]`
		: null;
}

/** Each of `classes` that compiles to nothing under `theme` and still claims, as {@link phantomClaim} says it. */
export function phantomClaims(classes: Iterable<string>, theme: ThemeSource = ""): string[] {
	const resolved = asTheme(theme);
	const claims = claimsFor(resolved);
	return [...classes].flatMap((cls) => phantomClaim(cls, readClass(cls, resolved, claims)) ?? []);
}
