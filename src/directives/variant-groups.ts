// ---------------------------------------------------------------------------
// Variant-group expansion (`prefix:{a b c}` → `prefix:a prefix:b prefix:c`)
// ---------------------------------------------------------------------------
// Every `@apply` body (directives/apply-groups.ts) and the editor's
// `expandVariantGroups` expand groups through {@link expandGroups}, and OutputMap
// (directives/output-map.ts) is how the editor path maps expanded offsets back to
// source. A class list has no groups: the token scan (scanner/token-grammar.ts)
// only finds where one ends, to report it and read past it. Where a group opens
// is here ({@link readGroupPrefix}), and the walk that reads group text is the
// class grammar's (vocabulary/grammar.ts, `walkGroupText`): where a bracket, an
// escape and a group end. The `@apply` body's own grammar — the parenthesised
// groups, the removed brace form — is directives/apply-groups.ts.

import {
	CC_BANG,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_COLON,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	isWhitespaceCode,
} from "../chars.js";
import { CSS_NAME_CHARS } from "../css/names.js";
import { type DiagnosticPlace, diagnostic } from "../diagnostics.js";
import { DISCARD, type Report } from "../report.js";
import { walkGroupText } from "../vocabulary/grammar.js";
import type { GroupSpan, OutputMap } from "./output-map.js";

/**
 * How much expansion may ADD, not how long the output may be (RI-1408). Plain
 * text passes through unchanged and costs nothing, so a large source file with
 * no groups in it never trips this — only real expansion growth does. A group
 * that would take the growth past it is dropped whole, as one nested too deep
 * is, and the rest of the input is read on.
 */
export const MAX_EXPANSION_GROWTH = 100_000;

/** The longest input the expander reads; a longer one is returned verbatim (RI-1407). */
export const MAX_EXPANSION_INPUT_LENGTH = 500_000;

/**
 * How deep groups may nest (RI-1409). Every level within it expands, each
 * member with every prefix in front of it. The bound is a safety budget, not a
 * style rule: no class carries this many variants, and the walk recurses once
 * per level, so input nested past it is runaway, and the whole group is
 * dropped — never a level of it, which would compile without the prefixes
 * outside it.
 */
export const MAX_VARIANT_GROUP_DEPTH = 32;

// ---------------------------------------------------------------------------
// The variant-group prefix
// ---------------------------------------------------------------------------

/**
 * The characters a variant group's prefix is made of, before each `:` — the
 * body of a character class; compile it with the `u` flag. `hover:{…}`,
 * `sm:hover:{…}`, `@md:{…}` and `café:{…}` open groups; `[&:hover]:{…}` and
 * `group-hover/item:{…}` do not, because a bracket and a `/` are not in it.
 *
 * The markup scanner's token grammar (scanner/token-grammar.ts), the expander and
 * the `@apply` readers (directives/apply-groups.ts) each decide where a group opens,
 * and a prefix one of them accepts and another does not is a group expanded by one
 * and read as a class by the other. Name characters are
 * {@link CSS_NAME_CHARS}, so a breakpoint named `café` can prefix a group as it
 * can prefix a class.
 */
const GROUP_SEGMENT_CHARS = String.raw`\w${CSS_NAME_CHARS}.@-`;

const GROUP_SEGMENT_RE = new RegExp(`^[${GROUP_SEGMENT_CHARS}]$`, "u");

/** {@link GROUP_SEGMENT_RE} for every ASCII code, read off the pattern once: the expander asks per character of a scanned file. */
const ASCII_GROUP_SEGMENT = Uint8Array.from({ length: 128 }, (_, code) =>
	GROUP_SEGMENT_RE.test(String.fromCharCode(code)) ? 1 : 0,
);

/** Whether a code point is one of the {@link GROUP_SEGMENT_CHARS}. A lone surrogate is not. */
function isGroupSegmentCodePoint(code: number): boolean {
	return code < 128
		? ASCII_GROUP_SEGMENT[code] === 1
		: GROUP_SEGMENT_RE.test(String.fromCodePoint(code));
}

/** Index past the run of segment characters starting at `i`, bounded by `end`. */
function segmentEnd(s: string, i: number, end: number): number {
	let at = i;
	while (at < end) {
		const code = s.codePointAt(at) as number;
		if (!isGroupSegmentCodePoint(code)) break;
		at += code > 0xffff ? 2 : 1;
	}
	return at;
}

/** What {@link readGroupPrefix} found. */
export interface GroupPrefix {
	/** Index of the `{` that opens the group, or -1 when none opens there. */
	readonly open: number;
	/**
	 * Where the read stopped: the `{` when one opens, past the last character
	 * the read could take otherwise. No position before it opens a group
	 * either, so a scan that found none can go on from there.
	 */
	readonly scanned: number;
}

/**
 * The group prefix read from `start` as far as `end`: runs of segment
 * characters ({@link GROUP_SEGMENT_CHARS}), each closed by a `:`, then the `{`
 * that opens the group. `sm:hover:{` opens one at its `{`; `sm:hover` and
 * `sm:[&]:{` open none.
 */
export function readGroupPrefix(s: string, start: number, end: number): GroupPrefix {
	let at = start;
	while (at < end) {
		const segment = segmentEnd(s, at, end);
		if (segment === at || segment >= end || s.charCodeAt(segment) !== CC_COLON) {
			return { open: -1, scanned: segment };
		}
		at = segment + 1;
		if (at < end && s[at] === "{") return { open: at, scanned: at };
	}
	return { open: -1, scanned: at };
}

/**
 * Whether the text just before `at` ends a group prefix — a segment character
 * and its `:` — so the delimiter at `at` opens a group. The look-behind form of
 * {@link readGroupPrefix}: a forward read reaches `at` from some start exactly
 * when this holds, which is what lets a reader that meets the delimiter first
 * (the `@apply` paren groups, the removed brace form) agree with the expander.
 */
export function endsGroupPrefix(s: string, at: number): boolean {
	if (at < 2 || s.charCodeAt(at - 1) !== CC_COLON) return false;
	const before = s.charCodeAt(at - 2);
	if (before < 0xdc00 || before > 0xdfff) return isGroupSegmentCodePoint(before);
	// The second half of a pair: the character is the pair, and a half alone is none.
	const pair = at >= 3 ? (s.codePointAt(at - 3) as number) : before;
	return pair > 0xffff && isGroupSegmentCodePoint(pair);
}

// ---------------------------------------------------------------------------
// Group bodies
// ---------------------------------------------------------------------------
// A group body is expanded *before* its prefix is distributed, so a nested
// group expands too. `memberSpans` splits a body at brace depth 0 — not on
// whitespace, which would cut `sm:{hover:{a b} p-4}` inside the inner group —
// so a nested group is one member however much whitespace is inside it.
// `leavesOf` reads it once, and both the budget and the output read those leaves,
// so the budget always sees the same multiplication the output does.

/** Where a group's delimiter closes, and whether the group nests past its depth. */
interface GroupClose {
	/** The index of the closing delimiter, or -1 when nothing closes it. */
	readonly close: number;
	/** Whether the group nests deeper than {@link MAX_VARIANT_GROUP_DEPTH}: dropped whole (RI-1409). */
	readonly tooDeep: boolean;
}

/**
 * Where the walk stops reading the group at `open`: its closing delimiter, the
 * first opener past `maxDepth` levels, or -1 when it reaches the end first.
 */
function delimiterStop(input: string, open: number, maxDepth: number): number {
	const paren = input.charCodeAt(open) === CC_PAREN_OPEN;
	const opener = paren ? CC_PAREN_OPEN : CC_BRACE_OPEN;
	const closer = paren ? CC_PAREN_CLOSE : CC_BRACE_CLOSE;
	return walkGroupText(input, open, input.length, (code, _i, parens, _brackets, braces) => {
		const depth = paren ? parens : braces;
		return code === opener ? depth >= maxDepth : code === closer && depth === 1;
	});
}

/**
 * The index of the delimiter that closes the one at `open` — the `)` of a
 * `(`, the `}` of a `{` — or -1 when nothing does, in both spellings, read by the
 * group walk (vocabulary/grammar.ts, `walkGroupText`): a bracket is a value whose
 * delimiters close nothing — the `}` of `content-['a}']` included — and an
 * escape is a character. The class-token grammar (scanner/token-grammar.ts,
 * `VARIANT_BRACKET`) reads the same bracket with one level of nesting and no
 * quotes, because a regex cannot count: for every spelling markup writes the
 * two agree, and a `]` inside a quote inside a bracket is a class the token scan
 * cuts and the compiler would reject either way.
 */
export function matchDelimiter(input: string, open: number): number {
	return delimiterStop(input, open, Number.POSITIVE_INFINITY);
}

/**
 * The `}` closing each `{` from `from` on, or -1 for one that never closes —
 * read by the walk {@link matchDelimiter} reads a group by, in one pass, so the
 * levels of a group nested past its depth are matched once rather than once
 * each. The brace depth the walk hands over is how many braces are open, so it
 * indexes the one each `}` closes.
 */
function braceCloses(input: string, from: number): Map<number, number> {
	const closes = new Map<number, number>();
	const opens: number[] = [];
	walkGroupText(input, from, input.length, (code, i, _parens, _brackets, braces) => {
		if (code === CC_BRACE_OPEN) {
			opens[braces] = i;
			closes.set(i, -1);
		} else if (code === CC_BRACE_CLOSE && braces > 0) {
			closes.set(opens[braces - 1], i);
		}
		return undefined;
	});
	return closes;
}

/**
 * A reader of where each `{` of `input` closes, and whether its group nests
 * past {@link MAX_VARIANT_GROUP_DEPTH}, for a scan that meets many: the groups
 * nested past it are matched in one pass rather than one each. The one depth
 * fallback: the expander reads it whole, and {@link groupCloser} the close.
 */
function groupCloses(input: string): (open: number) => GroupClose {
	let closes: Map<number, number> | null = null;
	return (open) => {
		const stop = delimiterStop(input, open, MAX_VARIANT_GROUP_DEPTH);
		if (stop === -1) return { close: -1, tooDeep: false };
		if (input.charCodeAt(stop) === CC_BRACE_CLOSE) return { close: stop, tooDeep: false };
		// Stopped at an opener past the depth: the group's own close, read once.
		closes ??= braceCloses(input, open);
		return { close: closes.get(open) ?? matchDelimiter(input, open), tooDeep: true };
	};
}

/**
 * A reader of where a `{` of `input` closes, -1 for one that never closes, for
 * a scan that meets many: nested past {@link MAX_VARIANT_GROUP_DEPTH}, they are
 * matched in one pass rather than one each, as the expander matches them.
 */
export function groupCloser(input: string): (open: number) => number {
	const closeOf = groupCloses(input);
	return (open) => closeOf(open).close;
}

/**
 * Top-level members of the body span [start, end), flat as [mStart, mEnd, …].
 * A member ends at whitespace outside every brace, so a nested group is one
 * member however much whitespace is inside it: the walk counts its braces.
 * Every brace in the body closes inside it — the group's own `}` is the first
 * one at its depth — so the count is back at 0 at each member's end.
 */
function memberSpans(input: string, start: number, end: number): number[] {
	const spans: number[] = [];
	let i = start;
	while (i < end) {
		while (i < end && isWhitespaceCode(input.charCodeAt(i))) i++;
		if (i >= end) break;
		const memberStart = i;
		const stop = walkGroupText(
			input,
			memberStart,
			end,
			(code, _at, _parens, _brackets, braces) => braces === 0 && isWhitespaceCode(code),
		);
		i = stop === -1 ? end : stop;
		spans.push(memberStart, i);
	}
	return spans;
}

/**
 * Just past the group whose body `close` closes: past the `!` written after
 * it, when there is one. That `!` is the group's, not its last member's — it
 * marks every class in the group important, as the one after a class marks
 * that class, so `hover:{p-4 p-2}!` is `hover:p-4! hover:p-2!` — and whatever
 * takes a group whole, to expand it, drop it or blank it, takes it too.
 */
export function pastGroup(input: string, close: number): number {
	return input.charCodeAt(close + 1) === CC_BANG ? close + 2 : close + 1;
}

/** One member that is not itself a group, and what it is written under. */
interface Leaf {
	readonly start: number;
	readonly end: number;
	/** The groups it stands in, outermost first: shared by its siblings. */
	readonly links: readonly GroupSpan[];
	/** The prefixes' concatenation: what the chain emits in front of it. */
	readonly prefix: string;
	/** Where the `!` it takes stands, or -1: the innermost marked group's around it, unless it carries its own. */
	readonly bang: number;
}

/**
 * Every leaf of `group`, each with the prefix chain in front of it. A member opens
 * a group exactly where a top-level span would ({@link readGroupPrefix}),
 * `[&:hover]:{ … }` included (it does not), and a group member's body is read in
 * its place — a marked one's too, its `!` after its `}`. Each member is visited
 * once, and a level's links and prefix are shared by its members.
 */
function leavesOf(input: string, group: GroupSpan, bang: number): Leaf[] {
	const leaves: Leaf[] = [];
	const read = (
		start: number,
		end: number,
		links: readonly GroupSpan[],
		prefix: string,
		marked: number,
	): void => {
		const spans = memberSpans(input, start, end);
		for (let k = 0; k < spans.length; k += 2) {
			const memberStart = spans[k];
			const memberEnd = spans[k + 1];
			const { open } = readGroupPrefix(input, memberStart, memberEnd);
			const ownBang = input.charCodeAt(memberEnd - 1) === CC_BANG;
			const close = ownBang ? memberEnd - 2 : memberEnd - 1;
			if (open === -1 || input.charCodeAt(close) !== CC_BRACE_CLOSE) {
				leaves.push({
					start: memberStart,
					end: memberEnd,
					links,
					prefix,
					bang: ownBang ? -1 : marked,
				});
				continue;
			}
			read(
				open + 1,
				close,
				[...links, { start: memberStart, open, close }],
				prefix + input.slice(memberStart, open),
				ownBang ? memberEnd - 1 : marked,
			);
		}
	};
	read(group.open + 1, group.close, [group], input.slice(group.start, group.open), bang);
	return leaves;
}

/** What `leaves` expand to, joined by one separator each. */
function expandedLength(leaves: readonly Leaf[]): number {
	let total = 0;
	for (const { start, end, prefix, bang } of leaves) {
		total += prefix.length + (end - start) + (bang >= 0 ? 1 : 0) + 1;
	}
	return total === 0 ? 0 : total - 1;
}

/**
 * The expansion as it is written, and its map when a sink wants positions.
 *
 * What is not a group passes through as one pending run — `[plainStart, …)`,
 * flushed as one slice when a group is written or dropped, or at the end —
 * rather than one string per position: the expander sees whole files.
 */
class Writer {
	private readonly parts: string[] = [];
	/** Exact length of everything written so far. */
	private length = 0;
	/** Start of the pending run of input that passes through unchanged. */
	private plainStart = 0;

	private readonly input: string;
	private readonly map: OutputMap | null;

	constructor(input: string, map: OutputMap | null) {
		this.input = input;
		this.map = map;
	}

	/**
	 * What expansion will have added once `leaves` stand for `input[from, to)`.
	 * The pending run passes through 1:1, so `length - plainStart` is what
	 * expansion has added so far, however much plain text came with it.
	 */
	growthWith(from: number, to: number, leaves: readonly Leaf[]): number {
		return this.length - this.plainStart + expandedLength(leaves) - (to - from);
	}

	/**
	 * `input[from, to)` dropped: what is left in its place is a token boundary,
	 * so no level of a dropped group reaches the class scan — never a partial
	 * token, which would compile without the prefixes outside it, nor a `!` on
	 * its own. Returns `to`, where the read goes on.
	 */
	drop(from: number, to: number): number {
		this.flush(from);
		this.space();
		this.plainStart = to;
		return to;
	}

	/**
	 * `input[from, to)` written as `leaves`, the chain distributed over each,
	 * joined by spaces. Returns `to`, where the read goes on.
	 */
	group(from: number, to: number, leaves: readonly Leaf[]): number {
		this.flush(from);
		leaves.forEach((leaf, index) => {
			if (index > 0) this.space();
			this.mapLeaf(leaf);
			this.parts.push(leaf.prefix, this.input.slice(leaf.start, leaf.end));
			this.length += leaf.prefix.length + (leaf.end - leaf.start);
			if (leaf.bang >= 0) {
				this.parts.push("!");
				this.length += 1;
			}
		});
		this.plainStart = to;
		return to;
	}

	/** The whole expansion, the input's tail passed through. */
	finish(): string {
		this.flush(this.input.length);
		return this.parts.join("");
	}

	/** The pending run, up to `to`, through to the output unchanged. */
	private flush(to: number): void {
		const from = this.plainStart;
		if (to <= from) return;
		this.map?.push(this.length, from, to - from);
		this.parts.push(this.input.slice(from, to));
		this.length += to - from;
		this.plainStart = to;
	}

	/** A token boundary: what a dropped group leaves, and what joins two members. */
	private space(): void {
		this.parts.push(" ");
		this.length += 1;
	}

	/**
	 * One identity piece per prefix link, then the member itself.
	 *
	 * The annotation is one contiguous source span, which for a one-link chain is
	 * the prefix itself and satisfies the ClassCandidate identity `groupPrefix slice
	 * + member slice === value`. A nested chain is not contiguous — `sm:` and `hover:`
	 * are separated by the delimiters they opened — so the annotation covers the
	 * chain *as written*, from the outermost prefix to the member. That is the right
	 * text to highlight; what it is not is a piece of the value, and the identity
	 * gives way to containment there.
	 */
	private mapLeaf({ start, end, links, prefix, bang }: Leaf): void {
		const { map } = this;
		if (map === null) return;
		let at = this.length;
		for (const link of links) {
			map.push(at, link.start, link.open - link.start);
			at += link.open - link.start;
		}
		// The chain span ends at the innermost `{`, not at the member: running it to
		// the member would swallow the siblings written before this one and
		// `outermostCandidates` would drop them as contained.
		const innermost = links[links.length - 1].open;
		map.pushMember(at, start, end - start, {
			prefixStart: links[0].start,
			prefixEnd: links.length === 1 ? innermost : innermost + 1,
			prefixOutLen: prefix.length,
			groups: links,
		});
		if (bang >= 0) map.pushBang(at + (end - start), bang, links);
	}
}

/**
 * `input` with its variant groups expanded (`hover:{a b}` is `hover:a hover:b`).
 * `report` hears what is wrong with a group — `[RI-1407]` input past its size,
 * `[RI-1408]` growth past its budget, `[RI-1409]` nesting past its depth — each
 * made at `site`. `map`, when given, is filled from the expansion back to
 * `input`.
 */
export function expandGroups(
	input: string,
	report: Report = DISCARD,
	site: DiagnosticPlace = {},
	map: OutputMap | null = null,
): string {
	if (!input.includes("{")) {
		map?.push(0, 0, input.length);
		return input;
	}

	if (input.length > MAX_EXPANSION_INPUT_LENGTH) {
		report.report(
			diagnostic(
				"RI-1407",
				`Variant group input exceeds the ${MAX_EXPANSION_INPUT_LENGTH} character limit, so it was read as written. Split the input.`,
				site,
			),
		);
		map?.push(0, 0, input.length);
		return input;
	}

	const out = new Writer(input, map);
	const closeOf = groupCloses(input);
	// Whether a group has been dropped for the growth budget, which is said once.
	let overBudget = false;
	let i = 0;

	while (i < input.length) {
		const { open, scanned } = readGroupPrefix(input, i, input.length);
		if (open === -1) {
			// No position inside the span the read took opens a group either, so
			// the whole of it joins the plain run at once.
			i = scanned > i ? scanned : i + 1;
			continue;
		}

		const { close, tooDeep } = closeOf(open);
		if (close < 0) {
			// A group that never closes is no group. Once a `{` has been
			// inspected, the positions inside its prefix are read again one at a
			// time rather than skipped: each reaches the same brace, and what the
			// brace walk reports is reported from each.
			i++;
			continue;
		}
		if (tooDeep) {
			// Dropped whole, to the brace that closes it.
			report.report(
				diagnostic(
					"RI-1409",
					`Variant group nesting exceeds the maximum depth of ${MAX_VARIANT_GROUP_DEPTH}. Chain prefixes instead of braces. The whole group was dropped.`,
					site,
				),
			);
			i = out.drop(i, pastGroup(input, close));
			continue;
		}

		// One group can outgrow the whole budget by itself: the prefix is copied
		// onto every member, so a long prefix over many members multiplies — and a
		// nested group multiplies again. Checking between groups would only notice
		// after the string it exists to prevent had already been built, so size
		// the expansion here and drop the group whole when it does not fit — its
		// close is the one just matched, so the input is still read once. A group
		// left verbatim was a token the class scan cut into pieces. A `!` after
		// the group is the group's, and is consumed with it.
		const end = pastGroup(input, close);
		const bang = end === close + 2 ? close + 1 : -1;
		const leaves = leavesOf(input, { start: i, open, close }, bang);
		if (out.growthWith(i, end, leaves) > MAX_EXPANSION_GROWTH) {
			if (!overBudget) {
				report.report(
					diagnostic(
						"RI-1408",
						`Variant group expansion exceeds the ${MAX_EXPANSION_GROWTH} character growth limit. Use fewer or smaller groups. Each group that would pass it was dropped whole.`,
						site,
					),
				);
				overBudget = true;
			}
			i = out.drop(i, end);
			continue;
		}
		i = out.group(i, end, leaves);
	}

	return out.finish();
}
