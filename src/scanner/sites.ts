// ---------------------------------------------------------------------------
// Class-list sites — where a file writes a class list, and how one is read
// ---------------------------------------------------------------------------
// Every place a file type writes a class list — an attribute, a binding, a
// directive, a helper call, a `className:` key, a `safelist()` — is a site of
// one kind: the pattern it is found by, and how one is read ({@link SiteKind}).
// The kinds are their collectors' (attribute-sites.ts, helper-collectors.ts),
// and the file types list theirs (class-extraction.ts). What they share is
// here: what one file's reading keeps between its sites, and how where a site
// stands — code, a tag, a literal, a comment, prose — decides how it is read.
//
// A file's sites are read in one walk in source order (`forEachMatchInOrder`),
// each kind resumed past what its last site read, and what one kind tells
// another is the walk's state, not a list one pass leaves for the next: the
// helper calls read so far ({@link SiteReading.calls}) say whether a
// `className:` stands in one's arguments. The whole-file scan reads what is left once every site is read
// (`extractInto`), so a class list's reading of a place is always the first.

import type { ScriptText } from "../js/cursor.js";
import type { Regions } from "./regions.js";
import type { CandidateSink } from "./sinks.js";

/** One call's argument list, `[start, end)` in the scanned source. */
export type CallSpan = readonly [start: number, end: number];

/**
 * A helper call's arguments, read: a call whose reader owns the `className:`
 * keys in them, or a variant config in one (`config`), whose structure the
 * whole-file scan reads around.
 */
export interface HelperCall {
	readonly span: CallSpan;
	readonly config: boolean;
}

/**
 * What reading one file's sites keeps between them. It is the file's text as a
 * walk reads it ({@link ScriptText}): its source, and the JSX elements its
 * regions found, so a call's or a value's walk closes where the file's reading
 * does.
 */
export interface SiteReading extends ScriptText {
	readonly sink: CandidateSink;
	readonly regions: Regions;
	/** The helper calls read so far, ascending by start. */
	readonly calls: HelperCall[];
	/** Whether `index`, asked in ascending order, stands in the arguments of a call read so far ({@link insideCalls}). */
	readonly inCall: (index: number) => boolean;
}

/**
 * Whether an index lies inside one of `calls` — of their configs alone, when
 * `configs` — which are ascending by start, may nest, and may grow between
 * two questions. Asked in ascending order, as a regex drive or a source walk
 * asks, so the calls are walked once.
 */
export function insideCalls(
	calls: readonly HelperCall[],
	configs = false,
): (index: number) => boolean {
	let next = 0;
	let reach = -1;
	return (index) => {
		while (next < calls.length && calls[next].span[0] <= index) {
			if (!configs || calls[next].config) reach = Math.max(reach, calls[next].span[1]);
			next++;
		}
		return index < reach;
	};
}

/** One kind of class-list site: its pattern, and how the site a match finds is read. */
export interface SiteKind {
	readonly re: RegExp;
	/** Read the site `match` found, and answer where the next site of this kind may start: past what it read. */
	readonly read: (reading: SiteReading, match: RegExpExecArray) => number | undefined;
}

/**
 * How a quoted value is closed: by JavaScript's rule ("script": a backslash
 * escapes, and the line ends the literal) or by markup's ("markup": the next
 * quote of the same kind closes it, whatever stands before it, and a value
 * may span lines). An HTML, Vue, Svelte, Astro or JSX attribute value is
 * markup; a string in code is script.
 */
export type QuoteRule = "script" | "markup";

/**
 * How a class-list site — `class=`, `cn(`, `className:` — found at a place in a
 * file is read:
 *
 * - In code or a tag it is written, and its value read with the rule of the
 *   region it stands in.
 * - In a literal it is written too — markup in a string, `` html`<div
 *   class="…">` `` — and its value is markup, read within that literal.
 * - In a comment or prose it is not written: a sentence that says `cn("p-2")`
 *   writes no call. Its value is still read within the region, as prose.
 */
export interface Site {
	readonly written: boolean;
	/** How a quoted value after the site is closed. */
	readonly rule: QuoteRule;
	/** Where its value has to end by: the end of the file, or of the region the site stands in. */
	readonly to: number;
}

/** How a site at `index` of the file `regions` cover is read — see {@link Site}. */
export function siteAt(regions: Regions, index: number): Site {
	const region = regions.regionAt(index);
	const kind = regions.kindOf(region);
	if (kind === "code") return { written: true, rule: "script", to: regions.length };
	if (kind === "tag") return { written: true, rule: "markup", to: regions.length };
	return { written: kind === "literal", rule: "markup", to: regions.endOf(region) };
}

/** Whether a value that starts at `index` starts where one can: not in prose or a comment. */
export function startsValue(regions: Regions, index: number): boolean {
	const kind = regions.kindAt(index);
	return kind !== "text" && kind !== "comment";
}
