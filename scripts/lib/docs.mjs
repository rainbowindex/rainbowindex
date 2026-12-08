// @ts-check

/**
 * Which lines of a markdown page are prose: fenced code is code, so a reader
 * of a page's structure — its headings, a table's rows — walks the lines
 * outside fences ({@link proseLines}). Where a fence opens and closes is the
 * engine's markdown scanner's rule, imported, so the docs readers and the
 * scanner cannot disagree about it. A script that imports this runs with
 * `./engine.mjs` preloaded, which resolves the scanner's sources.
 */

import { closesFence, fenceAt } from "../../src/scanner/markdown-regions.js";

/**
 * A page's lines outside fenced code, each with its 1-based number.
 *
 * Fences are read as CommonMark reads them: a fence opens on a run of three or
 * more backticks or tildes indented by up to three spaces, and a backtick run
 * opens none when the info string after it holds a backtick. It closes only on
 * a run of its own character at least as long as the one that opened it,
 * indented by up to three spaces, with nothing after it: a ```` ``` ```` line
 * inside a `~~~` fence is code, not the fence's end. The fence lines
 * themselves are not prose.
 *
 * @param {string} markdown
 * @returns {Generator<{ text: string; number: number }>}
 */
export function* proseLines(markdown) {
	/**
	 * The fence the line is in, or null outside one.
	 *
	 * @type {import("../../src/scanner/markdown-regions.js").Fence | null}
	 */
	let fence = null;
	let number = 0;
	let lineStart = 0;
	for (const text of markdown.split("\n")) {
		number++;
		if (fence === null) {
			fence = fenceAt(markdown, lineStart);
			if (fence === null) yield { text, number };
		} else if (closesFence(markdown, lineStart, fence)) {
			fence = null;
		}
		lineStart += text.length + 1;
	}
}

/**
 * The text under the `## heading` of `markdown`, to the next `##` heading:
 * fenced code included, and a `##` line inside a fence read as code, not as
 * the next heading. Throws when the page has no such heading.
 *
 * @param {string} markdown
 * @param {string} heading The heading's text, without the `## `.
 * @returns {string}
 */
export function sectionOf(markdown, heading) {
	const headings = [...proseLines(markdown)].filter(({ text }) => text.startsWith("## "));
	const at = headings.findIndex(({ text }) => text === `## ${heading}`);
	if (at === -1) throw new Error(`no "## ${heading}" section`);
	const lines = markdown.split("\n");
	const end = headings[at + 1]?.number ?? lines.length + 1;
	return lines.slice(headings[at].number, end - 1).join("\n");
}

/**
 * The body rows of the first table outside fenced code whose header row starts
 * with `header` (`| Capability |`), each as its cells, trimmed: the rows from
 * the one after the delimiter row to the first line that is not a row. A `\|`
 * stays inside its cell. Throws when the page has no such table.
 *
 * @param {string} markdown
 * @param {string} header
 * @returns {string[][]}
 */
export function tableRows(markdown, header) {
	const lines = [...proseLines(markdown)];
	const at = lines.findIndex(({ text }) => text.startsWith(header));
	if (at === -1) throw new Error(`no table whose header starts "${header}"`);
	/** @type {string[][]} */
	const rows = [];
	let previous = lines[at].number + 1;
	for (const { text, number } of lines.slice(at + 2)) {
		if (number !== previous + 1 || !text.startsWith("|")) break;
		rows.push(cellsOf(text));
		previous = number;
	}
	return rows;
}

/**
 * The cells of a table row, trimmed: what stands between its unescaped pipes,
 * the outer pipes optional.
 *
 * @param {string} row
 * @returns {string[]}
 */
function cellsOf(row) {
	const inner = row
		.trim()
		.replace(/^\|/, "")
		.replace(/(?<!\\)\|$/, "");
	return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}
