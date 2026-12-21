/**
 * Where a `@theme` value goes, once its key's target is known (theme.ts): a
 * directive's entry, `:root`, a modifier of an entry, or a shadow size's
 * `@utility`. The part of the `@theme` translation that reads nothing about
 * what ships — what a clear removes is theme-place.ts's, which reads the
 * preset's token lists — so the preset generator, which writes those lists,
 * places upstream's values by it too.
 */

import {
	type Entry,
	foundOf,
	handBack,
	isClear,
	mergeComments,
	type Reading,
	type ThemeDeclaration,
	valueAsWritten,
} from "./model.js";
import { type ShadowKey, shadowDeclarations } from "./shadows.js";
import { manualStep } from "./steps.js";
import type { Target } from "./theme.js";

/** What placing a value writes to: the theme being read, the steps it found, and the comments it handed back. */
export type Placing = Pick<Reading, "theme" | "steps" | "handedBack">;

/**
 * `declaration` as an entry, after the comments of the `earlier` one it
 * replaces: last wins, and no comment is lost.
 */
function entryOf(declaration: ThemeDeclaration, block: number, earlier: Entry | undefined): Entry {
	const origin = {
		found: foundOf(declaration),
		comments:
			earlier === undefined
				? declaration.comments
				: mergeComments(earlier.comments, declaration.comments),
		block,
	};
	return isClear(declaration)
		? { kind: "removal", value: "initial", nested: null, ...origin }
		: { kind: "defined", value: declaration.value, nested: null, ...origin };
}

/** Set `token` in `bucket` to `declaration`'s entry, after the one it replaces. */
export function setEntry(
	bucket: Map<string, Entry>,
	token: string,
	declaration: ThemeDeclaration,
	block: number,
): void {
	bucket.set(token, entryOf(declaration, block, bucket.get(token)));
}

/** The directive's entries in the theme being read, created on first use. */
export function bucketFor({ theme }: Placing, directive: string): Map<string, Entry> {
	let bucket = theme.directives.get(directive);
	if (bucket === undefined) {
		bucket = new Map();
		theme.directives.set(directive, bucket);
	}
	return bucket;
}

/** Give a declaration that lands in no entry's comments back to its block, which keeps them where it was. */
export function drop(reading: Placing, declaration: ThemeDeclaration, block: number): void {
	reading.handedBack.push(handBack(declaration.comments, block));
}

/**
 * A shadow size, as its `@utility`. A value the family's arbitrary form cannot
 * carry is a utility to write by hand.
 */
function setUtility(
	reading: Placing,
	declaration: ThemeDeclaration,
	{ family, utility }: ShadowKey,
	block: number,
): void {
	const declarations = shadowDeclarations(family, declaration.value);
	if (declarations === null) {
		reading.steps.push(manualStep("theme/shadow-value", foundOf(declaration), family, utility));
		drop(reading, declaration, block);
		return;
	}
	const { utilities } = reading.theme;
	const entry = entryOf(declaration, block, utilities.get(utility)?.entry);
	utilities.set(utility, { family, declarations, entry });
}

/**
 * A declaration carried into `:root`, where it stays a real custom property: the
 * one place `!important` means here what it meant under Tailwind.
 */
export function setRoot(reading: Placing, declaration: ThemeDeclaration, block: number): void {
	const { property, comments } = declaration;
	setEntry(
		reading.theme.root,
		property,
		{ property, value: valueAsWritten(declaration), comments },
		block,
	);
}

/** The {@link Target}s a value has a home under, whatever it is. */
export type ValueTarget = Extract<
	Target,
	{ readonly kind: "entry" | "root" | "modifier" | "utility" }
>;

/** Put a value — not a clear — where `target` says. */
export function placeValue(
	placing: Placing,
	declaration: ThemeDeclaration,
	target: ValueTarget,
	block: number,
): void {
	switch (target.kind) {
		case "entry":
			setEntry(bucketFor(placing, target.directive), target.token, declaration, block);
			return;
		case "root":
			setRoot(placing, declaration, block);
			return;
		case "modifier":
			placing.theme.modifiers.push({ ...target, declaration, block });
			return;
		case "utility":
			setUtility(placing, declaration, target, block);
			return;
	}
}
