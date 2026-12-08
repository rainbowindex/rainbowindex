// ---------------------------------------------------------------------------
// Regions — what each part of a file is, as its dialect reads it
// ---------------------------------------------------------------------------
// A source file is written in a dialect — script, script with JSX, markup, or
// Markdown — and every character of it stands in one region: code, a start or
// end tag, a literal, a comment, or text. The answer is read once per file,
// here, and the collectors ask it where a literal or a comment stands:
//
// - An apostrophe in JSX text, in Markdown prose or in an HTML text node is
//   text, and opens nothing.
// - A regular expression is a literal: `/'/` holds a quote and opens none.
// - A `<script>` block, an Astro frontmatter, a fenced code block, an inline
//   code span and an MDX `import` line are script inside the file around them.
// - A start tag's attribute value is a literal read by the markup rule — no
//   backslash escapes, and it may span lines — where a JavaScript string ends
//   on its line (sites.ts' `QuoteRule`).
//
// Each dialect is read as its row of {@link DIALECTS} says, each family by its
// own module — script-regions.ts, markup-regions.ts, markdown-regions.ts —
// and the JavaScript in every one of them on js/cursor.ts's `CodeCursor`, the
// walk the expression collectors take, so a file's regions and an expression's
// walk end a literal, a comment and a regular expression at the same place.
// A JSX element is the one thing a walk cannot tell on its own — `<b>Don't</b>`
// from a comparison and a quote — so the reading records where each element
// it read ends, and a collector walks with that ({@link Regions.jsx}); it
// records where each `{…}` it read closes too ({@link Regions.containerEnd}).
// The regions differ in one rule, the cursor's own option: a `}` closes an
// expression past a `(` that never closed.
//
// What the dialects cannot say for certain is guessed toward the old answer:
// a `<` that does not turn out to open a JSX element is a comparison, and a
// tag Markdown does not close is prose. Reading never fails; a guess that does
// not hold costs a region's precision, never the file.

import type { JSXReader } from "../js/cursor.js";
import type { Dialect } from "./dialects.js";
import { lexMarkdown, MARKDOWN, MDX } from "./markdown-regions.js";
import { lexAstro, lexMarkup, MARKUPS } from "./markup-regions.js";
import { CODE, RegionReader, type RegionKind } from "./region-reader.js";
import { lexScript } from "./script-regions.js";

// ---------------------------------------------------------------------------
// Dialects
// ---------------------------------------------------------------------------

/** How a dialect is read. */
interface DialectSpec {
	/** Read a whole file into `out`. */
	readonly read: (out: RegionReader) => void;
	/** Whether the file is prose, whose code spans are a sentence's words. */
	readonly prose: boolean;
}

const script = (jsx: boolean): DialectSpec => ({
	read: (out) => lexScript(out, 0, out.source.length, jsx),
	prose: false,
});
const markup = (dialect: "html" | "vue" | "svelte"): DialectSpec => ({
	read: (out) => lexMarkup(out, 0, out.source.length, MARKUPS[dialect]),
	prose: false,
});

/** Each dialect's reading (dialects.ts names a file's dialect). */
export const DIALECTS: Readonly<Record<Dialect, DialectSpec>> = {
	script: script(false),
	jsx: script(true),
	html: markup("html"),
	vue: markup("vue"),
	svelte: markup("svelte"),
	astro: { read: lexAstro, prose: false },
	markdown: { read: (out) => lexMarkdown(out, MARKDOWN), prose: true },
	mdx: { read: (out) => lexMarkdown(out, MDX), prose: true },
};

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

/**
 * A file's regions, read in its dialect the first time anything is asked of
 * them — a file no pass asks about is never read twice. A file with no
 * dialect is one code region, as every reader took it before there were
 * dialects.
 */
export class Regions {
	readonly #content: string;
	readonly #dialect: Dialect | null;
	#starts: readonly number[] | null = null;
	#kinds: readonly RegionKind[] = [];
	#elements: ReadonlyMap<number, number> = new Map();
	#containers: ReadonlyMap<number, number> = new Map();
	/** The region the last question was answered with. */
	#hint = 0;

	constructor(content: string, dialect: Dialect | null) {
		this.#content = content;
		this.#dialect = dialect;
	}

	/** The length of the file the regions cover. */
	get length(): number {
		return this.#content.length;
	}

	#read(): readonly number[] {
		if (this.#starts !== null) return this.#starts;
		const out = new RegionReader(this.#content);
		if (this.#dialect === null) out.mark(0, CODE);
		else DIALECTS[this.#dialect].read(out);
		const { starts, kinds, elements, containers } = out.finish();
		this.#starts = starts;
		this.#kinds = kinds;
		this.#elements = elements;
		this.#containers = containers;
		return starts;
	}

	/**
	 * How a walk over this file's JavaScript tells a JSX element from a
	 * comparison: where each element the reading found ends, by its `<`, or -1
	 * where none opens. Undefined when the reading found none, so a file with no
	 * JSX is walked as plain JavaScript.
	 */
	get jsx(): JSXReader | undefined {
		this.#read();
		return this.#elements.size === 0 ? undefined : this.#elementEnd;
	}

	readonly #elementEnd: JSXReader = (lt) => this.#elements.get(lt) ?? -1;

	/**
	 * The `}` closing the expression container whose `{` is at `open` — markup's
	 * `{…}`, Svelte's inside a quoted value, JSX's — as the reading closed it,
	 * past a `(` that never closed; -1 when none does, or no container opens
	 * there.
	 */
	containerEnd(open: number): number {
		this.#read();
		return this.#containers.get(open) ?? -1;
	}

	/** The region `index` stands in: a number {@link kindOf} and {@link endOf} take. */
	regionAt(index: number): number {
		const starts = this.#read();
		// The passes ask in ascending order, mostly, and often of one region
		// twice: the last answer, or the one after it, is tried first.
		const hint = this.#hint;
		if (starts[hint] <= index) {
			if (hint + 1 >= starts.length || index < starts[hint + 1]) return hint;
			if (hint + 2 >= starts.length || index < starts[hint + 2]) {
				this.#hint = hint + 1;
				return hint + 1;
			}
		}
		let low = 0;
		let high = starts.length - 1;
		while (low < high) {
			const mid = (low + high + 1) >> 1;
			if (starts[mid] <= index) low = mid;
			else high = mid - 1;
		}
		this.#hint = low;
		return low;
	}

	/** What the region is. */
	kindOf(region: number): RegionKind {
		this.#read();
		return this.#kinds[region];
	}

	/** What the region `index` stands in is. */
	kindAt(index: number): RegionKind {
		return this.kindOf(this.regionAt(index));
	}

	/** Where the region starts. */
	startOf(region: number): number {
		return this.#read()[region];
	}

	/** Where the region ends: the next one's start, or the end of the file. */
	endOf(region: number): number {
		const starts = this.#read();
		return region + 1 < starts.length ? starts[region + 1] : this.#content.length;
	}
}
