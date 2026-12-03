/**
 * Piecewise map from a transformed string's offsets back to source offsets.
 *
 * Pieces are ascending, non-overlapping identity spans (out length === src
 * length, identical text). Offsets between pieces (join separators, dropped
 * lines) belong to no piece. Built only when a sink wants positions: the build
 * path never allocates one.
 *
 * Browser-safe, importing nothing, as the class grammar around it is.
 */

/** One variant group a member stands in, as source offsets. */
export interface GroupSpan {
	/** Where the group's variant prefix starts: the `h` of `hover:{…}`. */
	readonly start: number;
	/** The delimiter that opens its body. */
	readonly open: number;
	/** The delimiter that closes it. */
	readonly close: number;
}

/** What a variant-group member's piece carries past its own text. */
export interface MemberOfGroups {
	/** The prefix chain as written, as a source span: the text to highlight. */
	readonly prefixStart: number;
	readonly prefixEnd: number;
	/**
	 * Output length of the prefix chain in front of the member. Equal to the prefix
	 * span's own length for an unnested group, and shorter than it once nesting is
	 * involved: `sm:{hover:{` is 11 source characters that produce the 9 output
	 * characters `sm:hover:`. It is what locates the start of the emitted token.
	 */
	readonly prefixOutLen: number;
	/** The groups it stands in, outermost first. */
	readonly groups: readonly GroupSpan[];
}

/** One span of the output, and where it came from. */
interface Piece {
	readonly out: number;
	readonly src: number;
	readonly len: number;
	/** On a member's piece. */
	readonly member?: MemberOfGroups;
	/** On the `!` a marked group gives the member before it: the groups it stands in. */
	readonly bangOf?: readonly GroupSpan[];
}

/** An output span in source offsets. */
export interface SourceSpan {
	readonly start: number;
	readonly end: number;
	/** The chain of a span that is a whole group member, prefix included. */
	readonly prefix?: { readonly start: number; readonly end: number };
	/** The groups that member stands in. */
	readonly groups?: readonly GroupSpan[];
}

export class OutputMap {
	private readonly pieces: Piece[] = [];

	/** An identity span of `len`, or nothing when it is empty. */
	push(out: number, src: number, len: number): void {
		if (len > 0) this.pieces.push({ out, src, len });
	}

	/** A variant-group member's own text. */
	pushMember(out: number, src: number, len: number, member: MemberOfGroups): void {
		if (len > 0) this.pieces.push({ out, src, len, member });
	}

	/**
	 * The `!` a marked group gives the member piece just pushed —
	 * `hover:{p-4 p-2}!` gives one to `p-4` and one to `p-2` — mapped to the group's
	 * own `!` at `src`. It is the group's, written after its close, so it is in no
	 * member's span: a span ending on it resolves to the member ({@link locate}).
	 */
	pushBang(out: number, src: number, groups: readonly GroupSpan[]): void {
		this.pieces.push({ out, src, len: 1, bangOf: groups });
	}

	/** Piece index containing out offset, or -1. */
	private find(out: number): number {
		const { pieces } = this;
		let lo = 0;
		let hi = pieces.length - 1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			const piece = pieces[mid];
			if (piece.out > out) hi = mid - 1;
			else if (piece.out + piece.len <= out) lo = mid + 1;
			else return mid;
		}
		return -1;
	}

	/**
	 * The span [outStart, outEnd) in source offsets, or null when it maps nowhere. A
	 * span ending inside a group-member piece resolves to that member's mapping
	 * wholesale — the visible token is the member; matches that begin in the prefix
	 * piece clamp to the member start. The prefix and the groups are attached only
	 * when the match starts exactly at the token start (prefix piece start): only
	 * then does the match's value contain the full prefix chain, keeping the
	 * ClassCandidate contract `groupPrefix slice + member slice === value`. Matches
	 * strictly inside a member (or crossing pieces) map to a plain span.
	 *
	 * For a member of a *nested* group the prefix span covers the whole chain as it
	 * is written — `sm:{hover:{` — so it is the text to highlight rather than a piece
	 * of the value: the concatenation identity holds only while the chain is one
	 * link, because the delimiters sit between the links.
	 *
	 * A span ending on the `!` a marked group gave a member ({@link pushBang})
	 * resolves as one ending with the member does, so the member is its span:
	 * `hover:p-2!` from `hover:{p-4 p-2}!` is `p-2`, not the group. A span of that
	 * `!` alone maps to it.
	 */
	locate(outStart: number, outEnd: number): SourceSpan | null {
		let j = this.find(outEnd - 1);
		if (j === -1) return null;
		let end = outEnd;
		if (this.pieces[j].bangOf !== undefined && outStart < this.pieces[j].out) {
			j -= 1;
			end = this.pieces[j].out + this.pieces[j].len;
		}
		const piece = this.pieces[j];
		const { member } = piece;
		if (member !== undefined) {
			const span = {
				start: piece.src + Math.max(0, outStart - piece.out),
				end: piece.src + (end - piece.out),
			};
			if (outStart !== piece.out - member.prefixOutLen) return span;
			return {
				...span,
				prefix: { start: member.prefixStart, end: member.prefixEnd },
				groups: member.groups,
			};
		}
		let first = piece;
		if (outStart < piece.out) {
			const i = this.find(outStart);
			if (i === -1) return null;
			first = this.pieces[i];
		}
		return { start: first.src + (outStart - first.out), end: piece.src + (end - piece.out) };
	}

	/**
	 * {@link locate}, then carried back through `before`, the map from the text this
	 * one was read from to the text that was cut from. A prefix or a group `before`
	 * has no place for is left off, and the span itself mapping nowhere is null.
	 */
	locateThrough(outStart: number, outEnd: number, before: OutputMap): SourceSpan | null {
		const span = this.locate(outStart, outEnd);
		return span === null ? null : before.carry(span);
	}

	/** A span of this map's output, its prefix and groups too, in source offsets. */
	carry({ start, end, prefix, groups }: SourceSpan): SourceSpan | null {
		const span = this.locate(start, end);
		if (span === null) return null;
		if (prefix === undefined) return { start: span.start, end: span.end };
		const carriedPrefix = this.locate(prefix.start, prefix.end);
		if (carriedPrefix === null) return { start: span.start, end: span.end };
		const carried = { start: span.start, end: span.end, prefix: carriedPrefix };
		const carriedGroups = groups === undefined ? null : this.carryGroups(groups);
		return carriedGroups === null ? carried : { ...carried, groups: carriedGroups };
	}

	/** Each group's offsets in source offsets, or null when one maps nowhere. */
	private carryGroups(groups: readonly GroupSpan[]): GroupSpan[] | null {
		const carried: GroupSpan[] = [];
		const at = (offset: number): number => this.locate(offset, offset + 1)?.start ?? -1;
		for (const { start, open, close } of groups) {
			const group = { start: at(start), open: at(open), close: at(close) };
			if (group.start < 0 || group.open < 0 || group.close < 0) return null;
			carried.push(group);
		}
		return carried;
	}
}
