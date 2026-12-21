/**
 * The string helpers several areas share and no area owns: a pattern built
 * from a literal, an ordering every output can rely on, a span blanked in
 * place, a generated word table, words listed as a sentence lists them, and
 * numbers as the output writes them — a size in megabytes, a value to a count
 * of decimals, a value held to a range. None is one subsystem's, so they sit at
 * the root rather than in `vocabulary/` or `css/`.
 *
 * How many decimals a value keeps is part of what the output says — a golden
 * stylesheet, an `oklch()` literal — so a caller names the count and the
 * direction ({@link roundTo}, {@link floorTo}) rather than spelling a power of
 * ten by hand.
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
 * keeps its offset — and, with `keepLineBreaks`, its line: for a reader that
 * has to report where the author wrote something after it has hidden what it
 * should not read.
 */
export function blank(text: string, options: BlankOptions = {}): string {
	return options.keepLineBreaks === true
		? text.replace(NOT_LINE_BREAK_RUN_RE, (run) => " ".repeat(run.length))
		: " ".repeat(text.length);
}

/**
 * A word list as a generated table writes it, in chunks a line long:
 * `["p px", "m mx"]` is `["p", "px", "m", "mx"]`: how a table of names is
 * written as text and split once at module init, rather than as one quoted
 * element per name. Words are separated by one space each.
 */
export function wordList(chunks: readonly string[]): string[] {
	return chunks.join(" ").split(" ");
}

/**
 * Words as a sentence lists them: `a`, `a and b`, `a, b and c` — or with `or`
 * for a sentence that offers them.
 */
export function proseList(words: readonly string[], last: "and" | "or"): string {
	return words.length < 2
		? words.join("")
		: `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;
}

/**
 * A byte count in megabytes, as every size message writes one: whole where it
 * is whole, else to one decimal — `5`, `6.2`.
 */
export function megabytes(bytes: number): string {
	const mb = bytes / 1_048_576;
	return Number.isInteger(mb) ? String(mb) : mb.toFixed(1);
}

/** `x` to `places` decimals, the nearest, a half rounding up: `roundTo(0.55 * 100, 4)` is `55`. */
export function roundTo(x: number, places: number): number {
	const scale = 10 ** places;
	return Math.round(x * scale) / scale;
}

/** `x` to `places` decimals, rounded down: for a value a rounding up would carry past a bound. */
export function floorTo(x: number, places: number): number {
	const scale = 10 ** places;
	return Math.floor(x * scale) / scale;
}

/** `x` held to [`lo`, `hi`]. */
export function clamp(x: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, x));
}

/** A range of a text, `start` to `end`, and what takes its place. */
export interface TextSpan {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

/**
 * `text` from `from` to `to`, with each span replaced by its own text and the
 * rest copied as it is. The spans come in ascending order and do not overlap,
 * and each lies inside `from`..`to`: a caller that cannot promise that orders
 * and filters them first, as the migrator's `splice` does.
 */
export function spliceSpans(
	text: string,
	spans: Iterable<TextSpan>,
	from = 0,
	to = text.length,
): string {
	let out = "";
	let copied = from;
	for (const span of spans) {
		out += text.slice(copied, span.start) + span.text;
		copied = span.end;
	}
	return out + text.slice(copied, to);
}
