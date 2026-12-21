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
// Each dialect is read as its row of dialect-registry.ts' `DIALECTS` says,
// each family by its own module — script-regions.ts, markup-regions.ts, markdown-regions.ts —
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
import { lazy } from "../memo.js";
import { DIALECTS } from "./dialect-registry.js";
import type { Dialect } from "./dialects.js";
import { RegionReader, type RegionKind } from "./region-reader.js";

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

/**
 * A file's regions, read in its dialect the first time anything is asked of
 * them — a file no pass asks about is never read twice. An untyped file is one
 * code region, as every reader took it before there were dialects.
 */
export class Regions {
	/** The length of the file the regions cover. */
	readonly length: number;
	readonly #read: () => ReturnType<RegionReader["finish"]>;
	/** The region the last question was answered with. */
	#hint = 0;

	constructor(content: string, dialect: Dialect) {
		this.length = content.length;
		this.#read = lazy(() => {
			const out = new RegionReader(content);
			DIALECTS[dialect].read(out);
			return out.finish();
		});
	}

	/**
	 * How a walk over this file's JavaScript tells a JSX element from a
	 * comparison: where each element the reading found ends, by its `<`, or -1
	 * where none opens. Undefined when the reading found none, so a file with no
	 * JSX is walked as plain JavaScript.
	 */
	get jsx(): JSXReader | undefined {
		const { elements } = this.#read();
		return elements.size === 0 ? undefined : (lt) => elements.get(lt) ?? -1;
	}

	/**
	 * The `}` closing the expression container whose `{` is at `open` — markup's
	 * `{…}`, Svelte's inside a quoted value, JSX's — as the reading closed it,
	 * past a `(` that never closed; -1 when none does, or no container opens
	 * there.
	 */
	containerEnd(open: number): number {
		return this.#read().containers.get(open) ?? -1;
	}

	/** The region `index` stands in: a number {@link kindOf} and {@link endOf} take. */
	regionAt(index: number): number {
		const { starts } = this.#read();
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
		return this.#read().kinds[region];
	}

	/** What the region `index` stands in is. */
	kindAt(index: number): RegionKind {
		return this.kindOf(this.regionAt(index));
	}

	/** Where the region starts. */
	startOf(region: number): number {
		return this.#read().starts[region];
	}

	/** Where the region ends: the next one's start, or the end of the file. */
	endOf(region: number): number {
		return this.#read().starts[region + 1] ?? this.length;
	}
}
