/**
 * `outermostCandidates`: the candidates that correspond to what was typed, one
 * per place in the source.
 *
 * The scanner's collectors read the same text more than once — the whole-file
 * scan and a context-aware pass each tokenize a literal — and where they cut it
 * differently, one candidate's span can sit inside another's: a helper call
 * written inside a string, `` "ri(`text-[${size}]`)" ``, is `text-` to the
 * helper pass and `text-[${size}]` to the whole-file scan.
 *
 * For a build that is invisible. For anything that maps a candidate back to a
 * *place in the source* — an underline, a quick fix, a hover — it is a defect:
 * two candidates for one place. This is the sweep that turns the scanner's
 * candidate stream into one entry per place; `authoredCandidates`
 * (candidates.ts) applies it before its origin filter.
 */

import type { ClassCandidate } from "./sinks.js";

/** A span that may contain a candidate: a candidate's own, or a group prefix (`candidate` null). */
interface Reach {
	readonly start: number;
	readonly end: number;
	readonly candidate: ClassCandidate | null;
	/** The candidate's place in the input. */
	readonly order: number;
}

/**
 * Drop every candidate whose source span lies inside another candidate's span.
 *
 * A candidate is dropped when some other span strictly contains it — another
 * candidate's own span, or the `groupPrefix` span a variant-group member
 * points back at. Two candidates over the identical span keep the first in
 * input order. Everything kept is returned in source order.
 *
 * Origins are untouched: filter to `attribute` / `helper` / `safelist` first
 * if prose and bare identifiers are not wanted either.
 */
export function outermostCandidates(candidates: readonly ClassCandidate[]): ClassCandidate[] {
	if (candidates.length < 2) return [...candidates];

	const spans: Reach[] = [];
	candidates.forEach((candidate, order) => {
		spans.push({ start: candidate.start, end: candidate.end, candidate, order });
		const prefix = candidate.groupPrefix;
		if (prefix) spans.push({ start: prefix.start, end: prefix.end, candidate: null, order });
	});
	// Start ascending, end descending: every span that strictly contains another
	// comes before it, and identical spans sit together.
	spans.sort((a, b) => a.start - b.start || b.end - a.end);

	// The furthest end of the spans before the current run of identical ones —
	// each of which starts at or before it and is not it, so a span is strictly
	// contained exactly when that reach is at or past its end. Kept spans never
	// share a start (the longer would contain the shorter), so they come out in
	// source order.
	const kept: ClassCandidate[] = [];
	let reach = Number.NEGATIVE_INFINITY;
	for (let i = 0; i < spans.length; ) {
		const { start, end } = spans[i];
		let first: Reach | null = null;
		for (; i < spans.length && spans[i].start === start && spans[i].end === end; i++) {
			const span = spans[i];
			if (span.candidate !== null && (first === null || span.order < first.order)) first = span;
		}
		if (first?.candidate && reach < end) kept.push(first.candidate);
		reach = Math.max(reach, end);
	}
	return kept;
}
