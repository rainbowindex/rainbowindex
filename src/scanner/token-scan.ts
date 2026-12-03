// ---------------------------------------------------------------------------
// Token scan — the one scan that drives the class grammar
// ---------------------------------------------------------------------------
// Every collector — the whole-file scan, an attribute's value, a helper call's
// literal — ends here with the text it found, read either as a file's text
// ({@link scanText}) or as a class list ({@link scanClassList}), on the grammar
// of token-grammar.ts; and here is what reading one reports: a class with
// whitespace in its brackets (RI-1412), and a brace group in a class list
// (RI-1413).

import {
	CC_BACKTICK,
	CC_COMMA,
	CC_EQUALS,
	CC_QUOTE_DOUBLE,
	CC_QUOTE_SINGLE,
	CC_SEMICOLON,
	isWhitespaceCode,
	skipWhileBack,
} from "../chars.js";
import { diagnostic } from "../diagnostics.js";
import { walkGroupText } from "../vocabulary/grammar.js";
import {
	expandGroups,
	groupCloser,
	pastGroup,
	readGroupPrefix,
} from "../directives/variant-groups.js";
import { forEachMatch } from "./regex-drive.js";
import { dropLongLines, type ScannedLines } from "./long-lines.js";
import type { CandidateSink } from "./sinks.js";
import { CLASS_RE, notAClass, type ScannedAs } from "./token-grammar.js";

/**
 * Whitespace inside an arbitrary value makes a class unreachable, not merely
 * unusual: `class`, `@a`/`@apply`, and `safelist()` all split their input on
 * whitespace — a class list's, HTML's and CSS's ASCII set (`classTokens`,
 * chars.ts) — so `bg-[url('a b')]` reaches the browser as the two tokens
 * `bg-[url('a` and `b')]` and matches nothing. The scanner has always dropped
 * these, silently, which leaves the author with no CSS and no reason why.
 */
function reportBracketWhitespace(sink: CandidateSink, cls: string): void {
	sink.report.report(
		diagnostic(
			"RI-1412",
			`Class "${cls}" has whitespace inside its arbitrary value, so it can never match an element: class attributes, @a, @apply and safelist() all split on whitespace. Use "_" for a space (\`bg-[url('a_b')]\` emits \`url('a b')\`) and "\\_" for a literal underscore. The class was skipped.`,
			{ file: sink.path },
		),
	);
}

/** The most of a group {@link reportBraceGroup} quotes back: a group has no upper bound, and a warning does. */
const MAX_QUOTED_GROUP = 200;

/**
 * A brace group in a class list. The browser reads the list word by word and
 * nothing rewrites it, so `hover:{underline p-4}` reaches the DOM as
 * `hover:{underline` and `p-4}`, and no rule the group could emit matches
 * either. The expander writes the fix, where it reads the prefix whole: a
 * bracket or a `/` opens no group to it, or one further along, and a group too
 * large or too deep comes back without its classes.
 *
 * `start` is where the group stands in the text the scan reads: the span, in
 * the file the diagnostic names, so the same group found twice is one warning,
 * and two groups are two, on every path (`placeKey`).
 */
function reportBraceGroup(sink: CandidateSink, group: string, start: number): void {
	const quotable = group.length <= MAX_QUOTED_GROUP;
	const expanded =
		quotable && readGroupPrefix(group, 0, group.length).open !== -1
			? expandGroups(group).trim()
			: "";
	const fix =
		expanded === "" || expanded.includes("{")
			? "Write each class with its own prefix."
			: `Write \`${expanded}\`.`;
	const quoted = quotable ? group : `${group.slice(0, MAX_QUOTED_GROUP)}...`;
	sink.report.report(
		diagnostic(
			"RI-1413",
			`A class list has no variant groups: the browser reads \`${quoted}\` word by word, nothing rewrites it, and no rule can match. No rule was emitted for it. ${fix}`,
			{ file: sink.path, span: [start, start + group.length] },
		),
	);
}

/** Whether a character only code has, outside a value's brackets, stands in the body [from, to). */
function bodyHoldsCode(text: string, from: number, to: number): boolean {
	return (
		walkGroupText(
			text,
			from,
			to,
			(code) =>
				code === CC_QUOTE_DOUBLE ||
				code === CC_QUOTE_SINGLE ||
				code === CC_BACKTICK ||
				code === CC_COMMA ||
				code === CC_SEMICOLON ||
				code === CC_EQUALS,
		) !== -1
	);
}

/**
 * Read the brace at `open`, which a variant prefix runs into, and answer where
 * the scan goes on: past the group it opens, or nowhere new when it opens none.
 * `offset` is where `text` stands in the document.
 *
 * No part of a group reaches the class scan. Read as text, its middle classes
 * would emit with no variant, and `hover:{p-4 bg-brand-100 underline}` would
 * give the element its `bg-brand-100` at rest, the one word the browser reads
 * whole.
 *
 * In a class list that is worth a warning. A file's text is read for whatever it
 * holds, so a group there is routine and goes unsaid: `const c = "hover:{a b}"`
 * is as likely a string that's no class. There the brace also has to stop short
 * of code, which is what tells it from the object in `{hover:{scale:"1.1 2"}}`,
 * whose strings are read on as the rest of the file is.
 */
function readBraceAfterPrefix(
	sink: CandidateSink,
	text: string,
	offset: number,
	open: number,
	closeOf: (open: number) => number,
	inClassList: boolean,
): number | undefined {
	const close = closeOf(open);
	if (close < 0) return undefined;
	const end = pastGroup(text, close);
	if (inClassList) {
		const start = skipWhileBack(text, open - 1, (code) => !isWhitespaceCode(code)) + 1;
		reportBraceGroup(sink, text.slice(start, end), offset + start);
	} else if (bodyHoldsCode(text, open + 1, close)) {
		return undefined;
	}
	return end;
}

/**
 * Read `source`, at `offset` in the original document, as a file's text: the
 * whole-file scan, whose grammar also matches code and prose, and the one
 * reading the minified-input guard applies to. `source` is the text, or the
 * text with its long lines already dropped by a caller that measured them.
 */
export function scanText(sink: CandidateSink, source: string | ScannedLines, offset = 0): void {
	const lines = typeof source === "string" ? dropLongLines(source) : source;
	scan(sink, lines, offset, "text");
}

/**
 * Read `text`, at `offset` in the original document, as a class list the
 * author wrote: an attribute value, a helper or safelist argument. A class
 * list is bounded by its own delimiters, so the minified-input guard, which is
 * for a file's lines, is no business of it: a library's `safelist()` holding
 * every icon class in one string is read whole, however long.
 */
export function scanClassList(sink: CandidateSink, text: string, offset: number): void {
	scan(sink, { text, map: null, dropped: 0 }, offset, "class-list");
}

/**
 * The token scan: CLASS_RE matching and {@link notAClass}, over text whose
 * over-long lines, if it is a file's, are already dropped. Position-aware sinks
 * receive spans translated back through that drop; the build path skips all
 * mapping.
 *
 * Whether the text is a class list decides three things: a rejected candidate
 * or a brace group is worth reporting (the same from the whole-file scan is routine),
 * a framework directive namespace is a class by position rather than syntax,
 * and the candidate carries its list, which makes it eligible for the origin of
 * the context it sits in.
 */
function scan(sink: CandidateSink, lines: ScannedLines, offset: number, as: ScannedAs): void {
	const inClassList = as === "class-list";
	const text = lines.text;
	const lineMap = lines.map;
	// A class list is read whole, its lines never dropped, so the text is the
	// list as it stands in the document: every candidate it yields shares it.
	const place = {
		offset,
		lineMap,
		list: inClassList ? { start: offset, end: offset + text.length } : undefined,
	};
	// Made once a brace is met: most files have no prefix running into one.
	let closeOf: ((open: number) => number) | undefined;

	forEachMatch(CLASS_RE, text, (match) => {
		const cls = match[1];
		// Only a prefix ends in a colon, and an empty token is a prefix's colon alone.
		if (cls === "" || cls.endsWith(":")) {
			closeOf ??= groupCloser(text);
			return readBraceAfterPrefix(
				sink,
				text,
				offset,
				match.index + match[0].length,
				closeOf,
				inClassList,
			);
		}
		const end = match.index + match[0].length;
		const rejected = notAClass(cls, as, text[end]);
		if (rejected !== null) {
			if (rejected === "whitespace-in-bracket" && inClassList) reportBracketWhitespace(sink, cls);
			return;
		}

		sink.add(cls, end - cls.length, cls.length, place);
	});
}
