/**
 * How the docs tests read the pages in `docs/`: the links a page makes, and the
 * anchors its headings get. Fenced code is code: the heading reader walks the
 * lines outside fences (`proseLines`, scripts/lib/docs.mjs). The link reader is
 * the exception, and says so: a link in a fence is text a reader can still
 * follow.
 */

import { proseLines } from "../../../scripts/lib/docs.mjs";

/** One link a page makes: its target as written, where that target starts, and the 1-based line it is on. */
export interface PageLink {
	readonly target: string;
	readonly start: number;
	readonly line: number;
}

/**
 * The links a markdown page makes, in page order: every `[label](target)` (an
 * image's too), and with `hrefs` every `href="…"` an HTML tag carries. Fenced
 * code is read like prose.
 */
export function linksOf(markdown: string, { hrefs = false } = {}): PageLink[] {
	// Each form, and where its target starts in a match: after `](`, after `href="`.
	const forms = [{ form: /\]\(([^)\s]+)\)/g, at: 2 }];
	if (hrefs) forms.push({ form: /href="([^"]+)"/g, at: 6 });
	return forms
		.flatMap(({ form, at }) =>
			[...markdown.matchAll(form)].map((match) => ({ target: match[1], start: match.index + at })),
		)
		.sort((a, b) => a.start - b.start)
		.map(({ target, start }) => ({
			target,
			start,
			line: markdown.slice(0, start).split("\n").length,
		}));
}

/** A heading as written: its depth and its text. */
interface Heading {
	readonly depth: number;
	readonly text: string;
}

/**
 * A page's headings, `#` to `######`, in order, as written — the headings
 * {@link anchorsOf} names. Fenced code is skipped, because a `## ` line in a
 * shell example is not a heading. Only `#` headings are read: the pages write no
 * setext heading (a line underlined with `===` or `---`).
 */
function headingsOf(markdown: string): Heading[] {
	const headings: Heading[] = [];
	for (const { text } of proseLines(markdown)) {
		const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(text);
		if (heading) headings.push({ depth: heading[1].length, text: heading[2] });
	}
	return headings;
}

/**
 * The anchors GitHub gives a page's headings, in order — the rule a
 * `page.md#section` link in this repository has to land on.
 *
 * Every heading of {@link headingsOf}, whatever its depth, is named from its
 * text as rendered: lowercased, every character but letters, marks, numbers,
 * spaces, `_` and `-` dropped, and spaces made `-`. A name already given on
 * the page takes the first free `-1`, `-2`, … after it, counted across every
 * heading, as GitHub's slugger does: `## Props` then `#### Props` are `props`
 * and `props-1`. The text as rendered is the heading with its markup gone; the
 * markup the pages' headings use is code spans and links, whose text stays. A
 * heading with any other markup — emphasis, an escape, inline HTML — throws
 * rather than being named by a guess: teach this rule its markup first.
 */
export function anchorsOf(markdown: string): string[] {
	/** How many repeats each name has had, keyed by every anchor given so far. */
	const given = new Map<string, number>();
	return headingsOf(markdown).map(({ text }) => {
		const base = renderedText(text)
			.trim()
			.toLowerCase()
			.replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
			.replace(/\s/g, "-");
		let anchor = base;
		while (given.has(anchor)) {
			const repeats = (given.get(base) ?? 0) + 1;
			given.set(base, repeats);
			anchor = `${base}-${repeats}`;
		}
		given.set(anchor, 0);
		return anchor;
	});
}

/** A heading's text with its markup gone, as it renders; see {@link anchorsOf}. */
function renderedText(heading: string): string {
	// Code spans are set aside whole: what is inside one is text, markup or not.
	let text = "";
	let at = 0;
	for (const span of heading.matchAll(/(`+)([\s\S]*?[^`])\1(?!`)/g)) {
		text += textOutsideCode(heading.slice(at, span.index), heading);
		text += /^ .* $/.test(span[2]) ? span[2].slice(1, -1) : span[2];
		at = span.index + span[0].length;
	}
	return text + textOutsideCode(heading.slice(at), heading);
}

/** A stretch of a heading outside its code spans, as rendered: a link is its text. */
function textOutsideCode(part: string, heading: string): string {
	const text = part.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
	// An underscore inside a word is not emphasis; anywhere else it, and the rest, is markup.
	if (/[*_\\<~[\]`]/.test(text.replace(/(?<=\w)_(?=\w)/g, ""))) {
		throw new Error(
			`heading "${heading}" uses markup the anchor rule is not stated for here — teach anchorsOf (__tests__/helpers/checkout/docs.ts) that markup, or reword the heading`,
		);
	}
	return text;
}
