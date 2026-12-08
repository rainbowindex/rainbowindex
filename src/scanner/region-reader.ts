// ---------------------------------------------------------------------------
// Region reading — what every dialect's reader shares
// ---------------------------------------------------------------------------
// The leaf of the region readers: the kinds a region is written as; the writer
// a reading marks them into, which owns the reading's protocol — how deep it
// follows nesting, how a guess that does not hold is taken back and what it
// costs, and the empty regions dropped once it is done — so a reader marks,
// nests and attempts, and keeps no state of the reading itself; the markup
// quote rule, which every markup value is closed by; and the small steps every
// reader takes. Besides the regions, a reading records where each JSX element
// and each expression container it read ends, which no region boundary says.

/**
 * What a region is:
 *
 * - "code": JavaScript, outside its literals and comments — a script block,
 *   an expression in markup, a template's interpolation.
 * - "tag": a markup or JSX start or end tag, outside its attribute values —
 *   names, `=`, the delimiters of a value.
 * - "literal": a literal's text, between its delimiters — a string, a
 *   template's text, a regular expression, an attribute value.
 * - "comment": a comment, its delimiters included.
 * - "text": markup and JSX text, and Markdown prose.
 */
export type RegionKind = "code" | "tag" | "literal" | "comment" | "text";

export const CODE = "code";
export const TAG = "tag";
export const LITERAL = "literal";
export const COMMENT = "comment";
export const TEXT = "text";

/**
 * Index of the quote closing the markup attribute value whose opening quote is
 * at `open`, or -1 when none does before `to`: the next quote of the same
 * kind, since a markup value has no escapes and may span lines.
 */
export function closingMarkupQuote(source: string, open: number, to = source.length): number {
	return indexOfBefore(source, source[open], open + 1, to);
}

/** Index of the first `needle` at or after `from` and before `to` in `source`, or -1. */
export function indexOfBefore(source: string, needle: string, from: number, to: number): number {
	const at = source.indexOf(needle, from);
	return at === -1 || at >= to ? -1 : at;
}

/**
 * Index of the next character `turns` — a global character class — finds at
 * or after `from`, or `to` when none stands before it: the one step a reader
 * takes to the next character its reading turns on, past text it has nothing
 * to say about.
 */
export function nextTurn(turns: RegExp, source: string, from: number, to: number): number {
	turns.lastIndex = from;
	return Math.min(turns.exec(source)?.index ?? to, to);
}

/** The characters text ends at — a JSX element's, a markup file's: an expression's `{`, a tag's `<`. */
export const TEXT_TURNS = /[{<]/g;

/**
 * Nesting a reading follows before it reads what is inside flat — a JSX
 * element in an expression in an element, a script in a fence. Real source
 * nests a handful of levels; the bound keeps a file of openers from recursing
 * without end. A template in an interpolation in a template costs no level: the
 * JavaScript walk keeps those on a stack of its own (js/cursor.ts).
 */
const MAX_DEPTH = 64;

/**
 * How much of the file, as a multiple of its length, the JSX elements that
 * turn out not to be ones may read before the reading stops trying. A `<`
 * that opens a type parameter list rather than an element (`type F = <T>(x:
 * T) => T`) reads to the end of the file before it is known, so the bound is
 * what keeps such a file linear.
 */
const JSX_RETRY_BUDGET = 4;

/** What a guess that did not hold answers instead of where it ends: where it stopped reading. */
export interface Failed {
	readonly failedAt: number;
}

/** A guess that did not hold, having read to `at`. */
export function failed(at: number): Failed {
	return { failedAt: at };
}

/**
 * Whether a reader's answer is that its guess did not hold: the one test of
 * the one protocol every region reader speaks, `T | Failed`.
 */
export function isFailed<T extends number | object>(read: T | Failed): read is Failed {
	return typeof read === "object" && "failedAt" in read;
}

/**
 * A file's regions, read: each one's start and kind, in order, the next one's
 * start its end — where each JSX element the reading found ends, by its `<`,
 * which a walk over a stretch of the file reads its elements by — and the `}`
 * that closes each expression container, by its `{`, or -1 for one that never
 * closes.
 */
export interface ReadRegions {
	readonly starts: readonly number[];
	readonly kinds: readonly RegionKind[];
	readonly elements: ReadonlyMap<number, number>;
	readonly containers: ReadonlyMap<number, number>;
}

/**
 * A reading of a file's regions: each one's start and kind so far, in order,
 * the next one's start its end — and the protocol a reader follows to nest
 * ({@link nested}) and to guess ({@link attempt}).
 */
export class RegionReader {
	readonly #starts: number[] = [];
	readonly #kinds: RegionKind[] = [];
	/** Where each guess that held ends, by where it opened: the JSX elements read. */
	readonly #elements = new Map<number, number>();
	/** The `}` closing each expression container read, by its `{`, or -1: see {@link container}. */
	readonly #containers = new Map<number, number>();
	/** The containers' `{`s, in the order read, so a guess that did not hold takes its own back. */
	readonly #containerOrder: number[] = [];
	/** How many levels the reading stands inside: {@link MAX_DEPTH} is its bound. */
	#depth = 0;
	/** What failed guesses may still read before none is made. */
	#budget: number;
	/** Whether a region was marked where the one before it starts, leaving that one empty. */
	#empty = false;
	readonly source: string;

	constructor(source: string) {
		this.source = source;
		this.#budget = source.length * JSX_RETRY_BUDGET;
	}

	/** From `at` on, the text is `kind`. A region the next one starts where it does is empty, and dropped once the reading is done. */
	mark(at: number, kind: RegionKind): void {
		const n = this.#kinds.length;
		if (n > 0 && this.#kinds[n - 1] === kind) return;
		if (n > 0 && this.#starts[n - 1] === at) this.#empty = true;
		this.#starts.push(at);
		this.#kinds.push(kind);
	}

	/** How many regions are marked so far. */
	get length(): number {
		return this.#kinds.length;
	}

	/** The expression container whose `{` is at `open` is closed by the `}` at `close`, or by none (-1). */
	container(open: number, close: number): void {
		this.#containers.set(open, close);
		this.#containerOrder.push(open);
	}

	/**
	 * `read`, and when it answers that it did not hold, forget what it marked:
	 * a guess the caller recovers from itself, at no cost to the budget
	 * {@link attempt} charges.
	 */
	tryRead<T extends number | object>(read: () => T | Failed): T | Failed {
		const saved = this.length;
		const containers = this.#containerOrder.length;
		const result = read();
		if (isFailed(result)) {
			this.#starts.length = saved;
			this.#kinds.length = saved;
			for (const open of this.#containerOrder.splice(containers)) this.#containers.delete(open);
		}
		return result;
	}

	/**
	 * `read` one level deeper — an expression, an element, a script block — or,
	 * past the bound on nesting, `flat`: what is inside read without following
	 * it.
	 */
	nested<T>(read: () => T, flat: () => T): T {
		if (this.#depth >= MAX_DEPTH) return flat();
		this.#depth++;
		const result = read();
		this.#depth--;
		return result;
	}

	/**
	 * Try `read`, a guess at what opens at `at` — a `<` that may open a JSX
	 * element — one level deeper ({@link nested}), and answer where it ends, or
	 * -1 when it did not hold — what the cursor's JSX reader answers
	 * (js/cursor.ts): what it marked is forgotten ({@link tryRead}), and what it
	 * read is charged to the reading's budget, so a file of guesses that never
	 * hold stays linear. Past the bound on nesting, or with the budget spent, no
	 * guess is made.
	 */
	attempt(at: number, read: () => number | Failed): number {
		if (this.#budget <= 0 || this.#depth >= MAX_DEPTH) return -1;
		const result = this.tryRead(() => this.nested(read, () => failed(at)));
		if (!isFailed(result)) {
			this.#elements.set(at, result);
			return result;
		}
		this.#budget -= Math.max(result.failedAt - at, 1);
		return -1;
	}

	/**
	 * The reading, done: the regions marked, with the empty ones a reading
	 * leaves — `""`, a template's text between two interpolations — dropped and
	 * the neighbours they parted joined, and the whole of a text nothing marked
	 * one code region.
	 */
	finish(): ReadRegions {
		if (this.length === 0) this.mark(0, CODE);
		const elements = this.#elements;
		const containers = this.#containers;
		if (!this.#empty) return { starts: this.#starts, kinds: this.#kinds, elements, containers };
		const starts: number[] = [];
		const kinds: RegionKind[] = [];
		const n = this.length;
		for (let region = 0; region < n; region++) {
			const start = this.#starts[region];
			const end = region + 1 < n ? this.#starts[region + 1] : this.source.length;
			if (end === start && region + 1 < n) continue;
			if (kinds.length > 0 && kinds[kinds.length - 1] === this.#kinds[region]) continue;
			starts.push(start);
			kinds.push(this.#kinds[region]);
		}
		return { starts, kinds, elements, containers };
	}
}

/**
 * Read the HTML comment whose `<!--` is at `lt`, a comment region, to its
 * `-->` or to `to`, and answer the index past it, `next` from there on.
 */
export function lexHTMLComment(
	out: RegionReader,
	lt: number,
	to: number,
	next: RegionKind,
): number {
	const close = indexOfBefore(out.source, "-->", lt + 4, to - 2);
	const end = close === -1 ? to : close + 3;
	out.mark(lt, COMMENT);
	out.mark(end, next);
	return end;
}
