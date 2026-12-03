/**
 * Typo suggestion helpers using optimal string alignment (OSA) distance —
 * Levenshtein plus adjacent transpositions, so `felx` → `flex` is distance 1.
 *
 * A leaf at the top of the tree, below every layer that suggests a name: the
 * class inspector (engine/), `--theme()` (theme/functions.ts) and the editor
 * entry. It sits here rather than in engine/ so that `--theme()` can
 * spell-check a variable name without importing the engine.
 */

/** The dp rows one search reuses: OSA needs one more than plain Levenshtein, for the transposition term. */
type Rows = readonly [Int32Array, Int32Array, Int32Array];

function osaDistance(a: string, b: string, maxDist: number, rows: Rows): number {
	const m = a.length;
	const n = b.length;
	if (Math.abs(m - n) > maxDist) return maxDist + 1;
	let [prevPrev, prev, cur] = rows;
	for (let i = 0; i <= m; i++) prev[i] = i;
	for (let j = 1; j <= n; j++) {
		cur[0] = j;
		let rowMin = j;
		for (let i = 1; i <= m; i++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let best = Math.min(cur[i - 1] + 1, prev[i] + 1, prev[i - 1] + cost);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				const transposed = prevPrev[i - 2] + 1;
				if (transposed < best) best = transposed;
			}
			cur[i] = best;
			if (best < rowMin) rowMin = best;
		}
		// Early termination: adjacent row minima differ by at most 1, so if this
		// row exceeds maxDist the previous row's minimum is ≥ maxDist and every
		// later cell — including the two-rows-back transposition term, which
		// adds 1 — stays above maxDist. The final distance cannot recover.
		if (rowMin > maxDist) return maxDist + 1;
		const recycled = prevPrev;
		prevPrev = prev;
		prev = cur;
		cur = recycled;
	}
	return prev[m];
}

/**
 * Find the closest match to `input` from a list of candidates.
 * Returns null if no candidate is within `maxDistance`.
 */
export function findClosest(
	input: string,
	candidates: Iterable<string>,
	maxDistance?: number,
): string | null {
	// Tight thresholds to avoid false suggestions on non-utility tokens.
	// Short strings (< 6 chars) get max 1, longer strings get max 2.
	const threshold = maxDistance ?? (input.length < 6 ? 1 : 2);
	if (input.length < 2) return null;

	// Indexed 0..input.length, the inner loop's dimension.
	const size = input.length + 1;
	const rows: Rows = [new Int32Array(size), new Int32Array(size), new Int32Array(size)];

	let best: string | null = null;
	let bestDist = threshold + 1;
	for (const c of candidates) {
		const d = osaDistance(input, c, bestDist - 1, rows);
		if (d < bestDist) {
			bestDist = d;
			best = c;
			if (d === 0) break;
		}
	}
	return best;
}
