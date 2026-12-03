// ---------------------------------------------------------------------------
// Regex drives — the scanner's regular expressions, driven without shared state
// ---------------------------------------------------------------------------
// Every regular expression the scanner shares at module level is driven here,
// so no shared regex carries a position between two reads.

/**
 * Each match of the global regex `regex` in `source`, in order, handed to
 * `visit`, which may return an index to resume from — past text it read
 * itself. The drive keeps its own position and sets `lastIndex` before every
 * `exec`, so a regex shared at module level carries nothing from one drive to
 * the next, and a drive nested in another's visit cannot move it.
 */
export function forEachMatch(
	regex: RegExp,
	source: string,
	// biome-ignore lint/suspicious/noConfusingVoidType: a visit that resumes nowhere returns nothing
	visit: (match: RegExpExecArray) => number | undefined | void,
): void {
	let at = 0;
	while (at <= source.length) {
		regex.lastIndex = at;
		const match = regex.exec(source);
		if (match === null) return;
		const end = match.index + match[0].length;
		const resume = visit(match);
		// An empty match would be found again where it stands.
		at = Math.max(end > match.index ? end : end + 1, resume ?? 0);
	}
}

/**
 * Each match of every global regex in `regexes`, in source order across them,
 * handed to `visit` with the index of the regex that found it: what driving
 * each with {@link forEachMatch} on its own finds — `visit`'s answer resumes
 * the regex that found the match, and no other — read in one pass, in the
 * order the source has it. Two patterns whose matches overlap are each found,
 * which one alternation of them could not promise. A tie goes to the regex
 * listed first.
 */
export function forEachMatchInOrder(
	regexes: readonly RegExp[],
	source: string,
	// biome-ignore lint/suspicious/noConfusingVoidType: a visit that resumes nowhere returns nothing
	visit: (which: number, match: RegExpExecArray) => number | undefined | void,
): void {
	const find = (which: number, at: number): RegExpExecArray | null => {
		if (at > source.length) return null;
		const regex = regexes[which];
		regex.lastIndex = at;
		return regex.exec(source);
	};
	const next = regexes.map((_, which) => find(which, 0));
	for (;;) {
		let which = -1;
		let first: RegExpExecArray | null = null;
		for (let k = 0; k < next.length; k++) {
			const match = next[k];
			if (match !== null && (first === null || match.index < first.index)) {
				which = k;
				first = match;
			}
		}
		if (first === null) return;
		const end = first.index + first[0].length;
		const resume = visit(which, first);
		// An empty match would be found again where it stands.
		next[which] = find(which, Math.max(end > first.index ? end : end + 1, resume ?? 0));
	}
}
