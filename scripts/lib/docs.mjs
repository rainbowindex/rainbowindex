// @ts-check

/**
 * How the pages in `docs/` are read: their links, and the anchors their
 * headings get. The docs tests read the pages through here, so a shape is read
 * one way, in one place. The diagnostics reference's own table is read by
 * `./diagnostics-reference.mjs`.
 *
 * Fenced code is code: every reader of a page's structure — its headings, the
 * reference's rows — walks the lines outside fences ({@link proseLines}). The
 * link reader is the exception, and says so: a link in a fence is text a reader
 * can still follow.
 */

/**
 * A page's lines outside fenced code, each with its 1-based number.
 *
 * A fence closes only on a run of its own character at least as long as the one
 * that opened it, with nothing after it, as CommonMark has it: a ```` ``` ````
 * line inside a `~~~` fence is code, not the fence's end. The fence lines
 * themselves are not prose.
 *
 * @param {string} markdown
 * @returns {Generator<{ text: string; number: number }>}
 */
export function* proseLines(markdown) {
	/** The run that opened the fence the line is in, or null outside one. */
	let fence = null;
	let number = 0;
	for (const text of markdown.split("\n")) {
		number++;
		const run = /^(`{3,}|~{3,})/.exec(text)?.[1];
		if (fence === null && run !== undefined) fence = run;
		else if (fence !== null) {
			const closes =
				run !== undefined &&
				run[0] === fence[0] &&
				run.length >= fence.length &&
				text.slice(run.length).trim() === "";
			if (closes) fence = null;
		} else yield { text, number };
	}
}

/**
 * The links a markdown page makes, in page order, each as its target as
 * written, where that target starts and the 1-based line it is on: every
 * `[label](target)` (an image's too), and with `hrefs` every `href="…"` an HTML
 * tag carries. Fenced code is read like prose.
 *
 * @param {string} markdown
 * @param {{ readonly hrefs?: boolean }} [options]
 * @returns {{ target: string; start: number; line: number }[]}
 */
export function linksOf(markdown, { hrefs = false } = {}) {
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

/** @typedef {{ depth: number; text: string }} Heading */

/**
 * A page's headings, `#` to `######`, in order, as written — the headings
 * {@link anchorsOf} names. Fenced code is skipped, because a `## ` line in a
 * shell example is not a heading. Only `#` headings are read: the pages write no
 * setext heading (a line underlined with `===` or `---`).
 *
 * @param {string} markdown
 * @returns {Heading[]}
 */
function headingsOf(markdown) {
	/** @type {Heading[]} */
	const headings = [];
	for (const { text } of proseLines(markdown)) {
		const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(text);
		if (heading) headings.push({ depth: heading[1].length, text: heading[2] });
	}
	return headings;
}

/**
 * The anchors GitHub gives a page's headings, in order — the rule a
 * `page.md#section` link in this repository has to land on, stated once here for
 * the check that holds them to it (`__tests__/core/docs-links.test.ts`).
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
 *
 * @param {string} markdown
 * @returns {string[]}
 */
export function anchorsOf(markdown) {
	/** How many repeats each name has had, keyed by every anchor given so far. */
	/** @type {Map<string, number>} */
	const given = new Map();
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

/**
 * A heading's text with its markup gone, as it renders; see {@link anchorsOf}.
 *
 * @param {string} heading
 */
function renderedText(heading) {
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

/**
 * A stretch of a heading outside its code spans, as rendered: a link is its text.
 *
 * @param {string} part
 * @param {string} heading
 */
function textOutsideCode(part, heading) {
	const text = part.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
	// An underscore inside a word is not emphasis; anywhere else it, and the rest, is markup.
	if (/[*_\\<~[\]`]/.test(text.replace(/(?<=\w)_(?=\w)/g, ""))) {
		throw new Error(
			`heading "${heading}" uses markup the anchor rule is not stated for here — teach anchorsOf (scripts/lib/docs.mjs) that markup, or reword the heading`,
		);
	}
	return text;
}
