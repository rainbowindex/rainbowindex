/**
 * The union of many files' classes, kept as a multiset so a rebuild pays only
 * for the files that changed. Re-unioning from scratch costs one Set.add per
 * class occurrence — 480k adds to rediscover the same 420 classes on a
 * 2000-file project — and an edit to one file would pay all of it.
 *
 * The counts are what make the incremental step sound: a class stays in the
 * union until the last file mentioning it stops doing so. The results are
 * index-aligned with the scanned file list, and a kept scan is handed back by
 * identity, so `results[i] !== previous[i]` marks exactly the files to re-fold.
 */

import type { FileScanResult } from "./scan-cache.js";

/** A running union of per-file scan results. */
export interface ClassUnion {
	results: readonly FileScanResult[];
	readonly counts: Map<string, number>;
	readonly classes: Set<string>;
}

/**
 * The union of `results`' classes: `previous`, re-folded at each slot whose
 * result changed, or a new union when there is none. A list of a different
 * length starts a new one too: the index alignment the diff relies on is gone.
 * Any other reshuffle is still correct, because the multiset is a sum over
 * slots — it just re-folds more slots than it needs to.
 */
export function unionOf(
	previous: ClassUnion | undefined,
	results: readonly FileScanResult[],
): ClassUnion {
	if (previous === undefined || previous.results.length !== results.length) {
		const union: ClassUnion = { results, counts: new Map(), classes: new Set() };
		for (const result of results) fold(union, result, 1);
		return union;
	}
	for (let i = 0; i < results.length; i++) {
		if (previous.results[i] === results[i]) continue;
		fold(previous, previous.results[i], -1);
		fold(previous, results[i], 1);
	}
	previous.results = results;
	return previous;
}

/** Fold one file's classes into the multiset; `delta` is +1 to add, -1 to drop. */
function fold(union: ClassUnion, result: FileScanResult, delta: 1 | -1): void {
	if (!result.ok) return;
	for (const cls of result.classes) {
		const next = (union.counts.get(cls) ?? 0) + delta;
		if (next > 0) {
			union.counts.set(cls, next);
			if (delta === 1) union.classes.add(cls);
		} else {
			union.counts.delete(cls);
			union.classes.delete(cls);
		}
	}
}
