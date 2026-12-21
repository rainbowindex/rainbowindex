// ---------------------------------------------------------------------------
// The dialect registry — one row per dialect, holding everything it is
// ---------------------------------------------------------------------------
// What each dialect (dialects.ts) is, in one row: how a file of its own is read
// into regions, how its code is read inside a file of another dialect, whether
// it is prose, which class-list sites it writes, and how what is left of its
// text is read. A dialect added to dialects.ts is a type error here until it
// has its row, and nothing else branches on which dialect a file is in: the
// region readers (regions.ts, and the fence reader in markdown-regions.ts) and
// the class extraction (class-extraction.ts) ask the row.
//
// A file the scanner has no reading of is the "untyped" row, not a missing
// one: one code region, read whole, for its `safelist()` calls alone.
//
// The registry imports every region reader, so a reader that needs another
// dialect's row — Markdown's fences — is handed {@link embeddedReading} by its
// row rather than importing this module, and the table is only read when a
// file is.

import {
	ASTRO_ATTRIBUTES,
	HTML_ATTRIBUTES,
	OBJECT_KEY,
	SCRIPT_ATTRIBUTES,
	SVELTE_ATTRIBUTES,
	VUE_ATTRIBUTES,
} from "./attribute-sites.js";
import type { Dialect } from "./dialects.js";
import { HELPER_SITES, SAFELIST_SITE } from "./helper-collectors.js";
import { lexMarkdown, type MarkdownSpec, type RangeReader } from "./markdown-regions.js";
import {
	BRACED_MARKUP_NAME_RE,
	HTML_TAG,
	lexAstro,
	lexMarkup,
	type MarkupSpec,
} from "./markup-regions.js";
import { CODE, type RegionReader, TEXT } from "./region-reader.js";
import { lexScript } from "./script-regions.js";
import type { SiteKind } from "./sites.js";

/** Everything a dialect is, as the scanner reads it. */
export interface DialectSpec {
	/** Read a whole file of this dialect into `out`. */
	readonly read: (out: RegionReader) => void;
	/**
	 * Read this dialect's code inside a file of another — a Markdown fence
	 * naming its language — or null where that code is text. Whole-file and
	 * embedded readings differ where a file has more than its code: an Astro
	 * frontmatter opens only a file of its own, and a fence of Markdown or of a
	 * language the scanner does not read is text.
	 */
	readonly embedded: RangeReader | null;
	/** Whether the file is prose, whose code spans are a sentence's words. */
	readonly prose: boolean;
	/** Its class-list sites, in the order a tie between two at one place goes. */
	readonly sites: readonly SiteKind[];
	/** The sites' patterns, in the same order. */
	readonly patterns: readonly RegExp[];
	/**
	 * The dialect whose regions tell its SVG geometry apart (svg-geometry.ts):
	 * its own, but for the untyped file, whose one code region says nothing,
	 * and which is told apart as markup.
	 */
	readonly geometry: Dialect;
	/**
	 * Whether the whole-file scan reads its text with the words of its code and
	 * tags blanked (class-extraction.ts' `readableText`). The untyped file's is
	 * read unblanked, the most permissive reading, since nothing says what its
	 * text is.
	 */
	readonly blanksCode: boolean;
}

/** A row, its patterns read off its sites. */
function row(spec: Omit<DialectSpec, "patterns">): DialectSpec {
	return { ...spec, patterns: spec.sites.map((site) => site.re) };
}

/** Script's sites: its attributes, its helper calls, its `className:` keys, and `safelist()`. */
const SCRIPT_SITES: readonly SiteKind[] = [
	...SCRIPT_ATTRIBUTES,
	...HELPER_SITES,
	OBJECT_KEY,
	SAFELIST_SITE,
];

/** Markup's sites: its attributes, its helper calls and `safelist()`. Its `class:` is no object key. */
function markupSites(attributes: readonly SiteKind[]): readonly SiteKind[] {
	return [...attributes, ...HELPER_SITES, SAFELIST_SITE];
}

/** JavaScript or TypeScript, with JSX elements or without. */
function script(name: Dialect, jsx: boolean): DialectSpec {
	return row({
		read: (out) => lexScript(out, 0, out.source.length, jsx),
		embedded: (out, from, to) => lexScript(out, from, to, jsx),
		prose: false,
		sites: SCRIPT_SITES,
		geometry: name,
		blanksCode: true,
	});
}

/**
 * A markup dialect, its tags and text read as `spec` says, and a file of its
 * own by `read`. Inside another file its markup is read one level deeper, and
 * past the bound on nesting is text.
 */
function markup(
	name: Dialect,
	spec: MarkupSpec,
	attributes: readonly SiteKind[],
	read: (out: RegionReader) => void = (out) => lexMarkup(out, 0, out.source.length, spec),
): DialectSpec {
	return row({
		read,
		embedded: (out, from, to) =>
			out.nested(
				() => lexMarkup(out, from, to, spec),
				() => out.mark(from, TEXT),
			),
		prose: false,
		sites: markupSites(attributes),
		geometry: name,
		blanksCode: true,
	});
}

/** Markdown, read as script for its sites, for the JSX and HTML it holds. Its fences inside another file are text. */
function markdown(name: Dialect, spec: MarkdownSpec): DialectSpec {
	return row({
		read: (out) => lexMarkdown(out, spec, embeddedReading),
		embedded: null,
		prose: true,
		sites: SCRIPT_SITES,
		geometry: name,
		blanksCode: true,
	});
}

/**
 * Vue writes HTML's tags: its bindings are quoted values, and its text's
 * `{{ … }}` is an expression. Svelte's `{…}` is an expression as an attribute,
 * as a value and inside a quoted value; Astro's as an attribute and as a
 * value, with JSX elements in it.
 */
const VUE: MarkupSpec = { tag: HTML_TAG, text: { opener: 2, jsx: false }, blockEnds: false };
const SVELTE: MarkupSpec = {
	tag: { ...HTML_TAG, name: BRACED_MARKUP_NAME_RE, braces: "quoted" },
	text: { opener: 1, jsx: false },
	blockEnds: true,
};
const ASTRO: MarkupSpec = {
	tag: { ...HTML_TAG, name: BRACED_MARKUP_NAME_RE, braces: "values", jsx: true },
	text: { opener: 1, jsx: true },
	blockEnds: false,
};

/** Each dialect's row. */
export const DIALECTS: Readonly<Record<Dialect, DialectSpec>> = {
	script: script("script", false),
	jsx: script("jsx", true),
	html: markup("html", { tag: HTML_TAG, text: null, blockEnds: false }, HTML_ATTRIBUTES),
	vue: markup("vue", VUE, VUE_ATTRIBUTES),
	svelte: markup("svelte", SVELTE, SVELTE_ATTRIBUTES),
	astro: markup("astro", ASTRO, ASTRO_ATTRIBUTES, (out) => lexAstro(out, ASTRO)),
	markdown: markdown("markdown", { jsxTags: false, esm: false, expressions: false }),
	mdx: markdown("mdx", { jsxTags: true, esm: true, expressions: true }),
	untyped: row({
		read: (out) => out.mark(0, CODE),
		embedded: null,
		prose: false,
		sites: [SAFELIST_SITE],
		geometry: "html",
		blanksCode: false,
	}),
};

/** How a dialect's code is read inside a Markdown file: its row's {@link DialectSpec.embedded}. */
function embeddedReading(dialect: Dialect): RangeReader | null {
	return DIALECTS[dialect].embedded;
}
