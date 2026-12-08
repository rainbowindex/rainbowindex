/**
 * `authoredCandidates`: the classes a person wrote, one candidate per place
 * ({@link outermostCandidates}, outermost.ts) and only from the origins that
 * mean a class was put there.
 *
 * Beside the extractors rather than in them: the compile path is entitled to
 * every value, and it is the lint rules and `migrate` that want one candidate per
 * class, and each asks here rather than of the other.
 */

import { extractClassCandidates, type SourceExtractionInput } from "./class-extraction.js";
import { outermostCandidates } from "./outermost.js";
import type { CandidateOrigin, ClassCandidate } from "./sinks.js";

/**
 * Origins that mean "a person put a class here". The scanner also reports the
 * words of literals, comments and prose it could not rule out, which are the
 * right thing to compile, since a class can be built from them, and the wrong
 * thing to check: a word in a paragraph is not a misspelled utility.
 */
const AUTHORED_ORIGINS: ReadonlySet<CandidateOrigin> = new Set(["attribute", "helper", "safelist"]);

/** Whether a candidate of `origin` is a class a person wrote (see `AUTHORED_ORIGINS`). */
export function isAuthoredOrigin(origin: CandidateOrigin): boolean {
	return AUTHORED_ORIGINS.has(origin);
}

/**
 * The classes a person wrote in `input`, one candidate each: what the lint
 * rules report on and what `migrate` checks against the migrated theme.
 *
 * `outermostCandidates` first, then the origin filter.
 */
export function authoredCandidates(input: SourceExtractionInput): ClassCandidate[] {
	return outermostCandidates(extractClassCandidates(input)).filter((candidate) =>
		isAuthoredOrigin(candidate.origin),
	);
}
