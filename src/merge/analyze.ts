/**
 * analyzeMerge(): editor-only merge diagnostics.
 *
 * Explains ri()'s right-most-wins conflict resolution by listening to the
 * shared merge loop. Split from merge/index.ts so the browser-facing runtime
 * file stays free of editor-only analysis; consumed by editor/session.ts, which
 * the editor hosts and the lint rules both hold.
 */

import { mergeUncached } from "./index.js";
import { readerFor } from "./published.js";
import type { CompilationSnapshot } from "./snapshot.js";

export interface MergeDrop {
	index: number;
	className: string;
	/** Ascending indices of the surviving classes that together claimed every
	 *  CSS property this class sets (`[font-size:16px]` and `leading-tight`
	 *  jointly dominate a `text-lg` that claims both). */
	overriddenBy: number[];
}

export interface MergeAnalysis {
	/** The merged output: identical to ri()'s result for this token list. */
	output: string;
	/** Indices of surviving classes, ascending. */
	kept: number[];
	/** Dropped classes with attribution, ascending by index. */
	dropped: MergeDrop[];
}

/**
 * Explain ri()'s conflict resolution for a list of class tokens: which classes
 * the right-most-wins scan drops, and which survivors claimed their properties.
 * Powers "this class is overridden" editor diagnostics.
 *
 * Unlike ri(), the input is pre-tokenized: one class per element, no falsy
 * filtering, no whitespace splitting, which is the token list an editor extracts
 * from one class attribute. `snapshot` binds custom utilities, text sizes and
 * color names the same way createRi(snapshot) does (editors build one with
 * createThemeSnapshot()). Uncached: call sites own their memoization.
 */
export function analyzeMerge(
	classes: readonly string[],
	snapshot: CompilationSnapshot,
): MergeAnalysis {
	const dropped: MergeDrop[] = [];
	const output = mergeUncached(classes, readerFor(snapshot), (index, owners) => {
		dropped.push({
			index,
			className: classes[index],
			overriddenBy: [...new Set(owners)].sort((a, b) => a - b),
		});
	});
	// The scan runs right to left.
	dropped.reverse();
	const droppedIndexes = new Set(dropped.map((drop) => drop.index));
	return {
		output,
		kept: classes.flatMap((_, index) => (droppedIndexes.has(index) ? [] : [index])),
		dropped,
	};
}
