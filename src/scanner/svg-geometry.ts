// ---------------------------------------------------------------------------
// SVG geometry — the attribute values that are never class lists
// ---------------------------------------------------------------------------
// SVG geometry attributes carry unbounded numeric blobs, never class lists.
// Their values tokenize cleanly against the class grammar — `d="M255.75,40c-.35…"`
// yields hundreds of digit fragments (`40c-.35-1.1-1.04`, `9.17-57.2`), each one
// a wasted compile lookup and cache entry on every build of every file with an
// inline icon. So they are blanked before any collector reads the file.
//
// `d` and `points` are also ordinary variable names, and `let d = "hidden
// md:block"` holds a class list like any other string. What tells the two apart
// is the region the name stands in: a tag's, or markup in a literal. A name list
// of elements could not say that, since a wrapper component (`<Glyph d=…>`) can
// be called anything.

import { blank } from "../text.js";
import { forEachMatch } from "./regex-drive.js";
import { closingMarkupQuote } from "./region-reader.js";
import type { Regions } from "./regions.js";

/** A quoted geometry attribute, up to its opening quote. `id=`, `data-d=` and `width=` do not match. */
const GEOMETRY_VALUE_RE = /(?<![\w-])(?:d|points)\s*=\s*["']/g;
/**
 * Punctuation no start tag holds outside a value or an expression. Seeing it
 * means the `<` was an operator: `if (a <b && c) { let d = "flex" }` in a file
 * read as markup because it has no dialect.
 */
const NOT_IN_A_TAG_RE = /[;,)]/;

/**
 * `content` with its geometry values blanked, `regions` saying what each part of
 * it is: a file with no dialect has to be handed a markup reading, since one
 * code region says nothing. Spaces, not removal: the replacement is the same
 * length and keeps its line breaks, so every candidate span the editor path
 * reports still points at the original text, and the long-line guard counts the
 * source's lines.
 */
export function blankSvgGeometry(content: string, regions: Regions): string {
	const spans: Array<readonly [start: number, end: number]> = [];
	forEachMatch(GEOMETRY_VALUE_RE, content, (match) => {
		const region = regions.regionAt(match.index);
		const kind = regions.kindOf(region);
		const from = regions.startOf(region);
		if (kind === "tag") {
			if (NOT_IN_A_TAG_RE.test(content.slice(from, match.index))) return undefined;
		} else if (kind !== "literal" || content.lastIndexOf("<", match.index) < from) {
			// A literal holds geometry only as markup: `html\`<path d="…" />\``.
			return undefined;
		}
		const open = match.index + match[0].length - 1;
		const close = closingMarkupQuote(
			content,
			open,
			kind === "literal" ? regions.endOf(region) : content.length,
		);
		if (close === -1) return undefined;
		spans.push([open + 1, close]);
		return close + 1;
	});
	if (spans.length === 0) return content;
	let out = "";
	let copied = 0;
	for (const [start, end] of spans) {
		out +=
			content.slice(copied, start) + blank(content.slice(start, end), { keepLineBreaks: true });
		copied = end;
	}
	return out + content.slice(copied);
}
