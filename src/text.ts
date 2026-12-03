/**
 * The string helpers several areas share and no area owns: a pattern built
 * from a literal, an ordering every output can rely on, a span blanked in
 * place, a generated word table and a size in megabytes. None is one
 * subsystem's, so they sit at the root rather than in `vocabulary/` or `css/`;
 * what a single character is, and the whitespace sets, are `chars.ts`'s.
 * Indenting CSS is the printer's (css/print.ts).
 */

/** `text` with every regular-expression metacharacter escaped, for building a pattern from a literal. */
export function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Locale-independent string comparator for deterministic output ordering, by
 * UTF-16 code unit: `\u{1F600}` sorts before `！` although its code point is
 * higher. `localeCompare` collates via ICU, which differs across Node builds and
 * versions, and this does not.
 */
export function compareCodeUnits(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** How {@link blank} blanks. */
export interface BlankOptions {
	/**
	 * Keep each line break — line feed, carriage return, and the Unicode line
	 * and paragraph separators — so a line of the blanked text is the line it
	 * was, and a line count over it still lands on the author's. Left out, every
	 * character becomes a space.
	 */
	readonly keepLineBreaks?: boolean;
}

/** A run of characters that are not line breaks, as {@link BlankOptions.keepLineBreaks} counts one. */
const NOT_LINE_BREAK_RUN_RE = /[^\n\r\u2028\u2029]+/g;

/**
 * `text` turned into spaces, one for each code unit, so whatever follows it
 * keeps its offset — and, with `keepLineBreaks`, its line. The one blanker, for
 * every reader that has to report where the author wrote something after it
 * has hidden what it should not read: a comment or a string
 * (css/comments.ts' `blankSpan`), a block's interior (css/top-level.ts'
 * `blankBlocks`), the scanner's SVG geometry, expression and class-list
 * readers, and the editor's `blankTrivia`.
 */
export function blank(text: string, options: BlankOptions = {}): string {
	return options.keepLineBreaks === true
		? text.replace(NOT_LINE_BREAK_RUN_RE, (run) => " ".repeat(run.length))
		: " ".repeat(text.length);
}

/**
 * A word list as a generated table writes it, in chunks a line long:
 * `["p px", "m mx"]` is `["p", "px", "m", "mx"]`. The one way a table of names
 * is written as text and split once at module init — the root names, the
 * length units, the type hints, the claim tables — rather than as one quoted
 * element per name.
 */
export function wordList(chunks: readonly string[]): string[] {
	return chunks.join(" ").split(" ");
}

/**
 * A byte count in megabytes, as every size message writes one: whole where it
 * is whole, else to one decimal — `5`, `6.2`.
 */
export function megabytes(bytes: number): string {
	const mb = bytes / 1_048_576;
	return Number.isInteger(mb) ? String(mb) : mb.toFixed(1);
}
