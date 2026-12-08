// ---------------------------------------------------------------------------
// Long lines — the whole-file scan's minified-input guard
// ---------------------------------------------------------------------------
// A file's lines past {@link MAX_LINE_LENGTH} are dropped before the whole-file
// scan reads it, and counted, which is what RI-1411 reports. A line ends where
// JavaScript ends one: at a line feed, a carriage return, or a Unicode line or
// paragraph separator (js/chars.ts' `lineEndAt`), so a file whose lines end in
// a carriage return is as many lines as it shows. A CRLF is two line ends with
// an empty line between, which no length check sees.

import { OutputMap } from "../vocabulary/output-map.js";
import { lineEndAt } from "../js/chars.js";
import { MAX_LINE_LENGTH } from "./token-grammar.js";

/** The text a token scan reads: its source with the over-long lines dropped. */
export interface ScannedLines {
	readonly text: string;
	/** Back to the source's offsets, when a line was dropped. */
	readonly map: OutputMap | null;
	/** How many lines were dropped. */
	readonly dropped: number;
}

/**
 * `source` with every line over {@link MAX_LINE_LENGTH} dropped — including a
 * single-line minified file, which is just the degenerate one-line case — and
 * how many were. The whole-file scan's count is what RI-1411 reports, so the
 * lines are measured once per file.
 */
export function dropLongLines(source: string): ScannedLines {
	if (source.length <= MAX_LINE_LENGTH) return { text: source, map: null, dropped: 0 };
	// Measured first: the common all-short-lines case must not rebuild the file.
	let dropped = 0;
	for (let start = 0; start <= source.length; ) {
		const end = lineEndAt(source, start);
		if (end - start > MAX_LINE_LENGTH) dropped++;
		start = end + 1;
	}
	if (dropped === 0) return { text: source, map: null, dropped };
	const parts: string[] = [];
	// Built whatever reads the result: a dropped line is the rare path, and the
	// sink that keeps positions is the one that maps through it.
	const map = new OutputMap();
	let outLen = 0;
	for (let start = 0; start <= source.length; ) {
		const end = lineEndAt(source, start);
		if (end - start <= MAX_LINE_LENGTH) {
			map.push(outLen, start, end - start);
			outLen += end - start + 1;
			parts.push(source.slice(start, end));
		}
		start = end + 1;
	}
	return { text: parts.join("\n"), map, dropped };
}
