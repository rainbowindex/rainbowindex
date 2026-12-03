// ---------------------------------------------------------------------------
// Source spans — where a scanned token stands in the document
// ---------------------------------------------------------------------------
// The way back from the text a token was read in to the document it was cut
// from: through the group expansion, the long-line drop, an `@apply` body's
// pieces. The token scan (token-scan.ts) and the stylesheet's `@apply` reader
// (apply-statements.ts) both map through it.

import type { OutputMap, SourceSpan } from "../directives/output-map.js";

/** One variant group a member stands in: see {@link ClassCandidate.groups}. */
export interface CandidateGroup {
	/** Where the group's variant prefix starts: the `h` of `hover:{…}`. */
	readonly start: number;
	/** The delimiter that opens its body. */
	readonly open: number;
	/** The delimiter that closes it. */
	readonly close: number;
}

/** Where a candidate stands in the original source. */
export interface CandidateSpan {
	/** Absolute [start, end) span of the visible token in the original source.
	 *  `source.slice(start, end)` is the member token for group members and
	 *  the value itself everywhere else. */
	readonly start: number;
	readonly end: number;
	/** For a member of an `@apply` group: span of the group's variant prefix (`hover:`).
	 *  For a member of a *nested* group it is the whole prefix chain as written
	 *  — `sm:(hover:(` — because the links are separated by the delimiters they
	 *  opened and no single slice of the source is the prefix. So
	 *  `groupPrefix slice + start..end slice === value` holds for an unnested
	 *  group and not for a nested one, nor for a group marked important: the
	 *  `!` after `hover:(p-4 p-2)!` is the group's, so `value` ends in it and
	 *  the member's span does not. What holds either way is that the span
	 *  is real source text, and that it ends before the member, so it never
	 *  contains a sibling written earlier. */
	readonly groupPrefix?: { start: number; end: number };
	/**
	 * For a member of an `@apply` group: each group it stands in, outermost first —
	 * where the group's variant prefix starts, and the delimiters that open and
	 * close its body — so `sm:(hover:(p-2))` gives the member `p-2` two, and the
	 * innermost is the last. Real source offsets, the closing one included:
	 * `source.slice(open + 1, close)` is the group's body as written, and
	 * `source.slice(start, close + 1)` the group whole — one character more
	 * when a `!` at `close + 1` marks it important, since that `!` is the
	 * group's and no member's.
	 */
	readonly groups?: readonly CandidateGroup[];
	/**
	 * The class list the candidate was read from, [start, end) in the source —
	 * one attribute value, one string literal, one run of a template literal's
	 * text, its edges' whitespace aside — so candidates of one list carry equal
	 * spans, and two lists never do. Absent for a candidate no class-list
	 * collector read: the whole-file scan's alone, which no author origin
	 * certifies either.
	 */
	readonly list?: { start: number; end: number };
}

/**
 * How a token found in a scanned text is taken back to the document: `offset`
 * is where that text starts, and the maps lead from it to the text it was cut
 * from. `list` is the class list the token was read from, when one was.
 */
export interface TokenPlace {
	readonly offset?: number;
	readonly expansionMap?: OutputMap | null;
	readonly lineMap?: OutputMap | null;
	readonly list?: { start: number; end: number };
}

/**
 * Where the token of `length` at `start` in an expansion stands in the
 * original document — back through the group expansion, then through
 * `lineMap` from the text the expander read to the text it was cut from (the
 * long-line drop; an `@apply` body's pieces, editor/apply-statements.ts),
 * then moved by `offset`, where that text starts — or null when it maps
 * nowhere: a token the expansion made up. A group member carries the prefix it
 * was read under and the groups it stands in, and every token of a class list
 * carries `list`.
 */
export function sourceSpan(
	start: number,
	length: number,
	{ offset = 0, expansionMap = null, lineMap = null, list }: TokenPlace,
): CandidateSpan | null {
	const end = start + length;
	const located: SourceSpan | null =
		expansionMap === null
			? (lineMap?.locate(start, end) ?? { start, end })
			: lineMap === null
				? expansionMap.locate(start, end)
				: expansionMap.locateThrough(start, end, lineMap);
	if (located === null) return null;
	const span: { -readonly [K in keyof CandidateSpan]: CandidateSpan[K] } = {
		start: located.start + offset,
		end: located.end + offset,
	};
	if (located.prefix !== undefined) {
		span.groupPrefix = { start: located.prefix.start + offset, end: located.prefix.end + offset };
		if (located.groups !== undefined) {
			span.groups = located.groups.map(({ start: at, open, close }) => ({
				start: at + offset,
				open: open + offset,
				close: close + offset,
			}));
		}
	}
	if (list !== undefined) span.list = list;
	return span;
}
