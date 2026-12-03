// ---------------------------------------------------------------------------
// Markdown regions — prose, with the code and markup it holds
// ---------------------------------------------------------------------------
// Markdown is prose, with fenced code blocks read in the language their info
// string names, inline code spans read as script, and raw HTML read as markup;
// MDX adds its ESM blocks, its JSX tags and its `{…}` expressions. A tag its
// paragraph does not close is prose.

import {
	CC_BACKSLASH,
	CC_BACKTICK,
	CC_BRACE_OPEN,
	CC_GREATER_THAN,
	CC_LESS_THAN,
	CC_NEWLINE,
	CC_RETURN,
	CC_SLASH,
	CC_SPACE,
	CC_STAR,
	CC_TAB,
	CC_TILDE,
	asciiLowercase,
	isLetterCode,
	isWhitespaceCode,
	skipWhile,
} from "../chars.js";
import { isFailed, lexHTMLComment, type RegionReader, TEXT } from "./region-reader.js";
import { HTML_TAG, lexMarkup, type Markup } from "./markup-regions.js";
import { JSX_TAG, lexExpression, lexScript, lexTag } from "./script-regions.js";

/** The info-string words whose fenced block is script without JSX, and with it. */
const FENCE_SCRIPT = new Set(["ts", "typescript", "mts", "cts", "json", "jsonc", "json5"]);
const FENCE_JSX = new Set(["", "js", "javascript", "mjs", "cjs", "jsx", "tsx"]);
/** The info-string words whose fenced block is markup, and in which dialect. */
const FENCE_MARKUP: ReadonlyMap<string, Markup> = new Map<string, Markup>([
	["html", "html"],
	["htm", "html"],
	["xml", "html"],
	["svg", "html"],
	["vue", "vue"],
	["svelte", "svelte"],
	["astro", "astro"],
]);

/** A space: what indents a fence. */
function isSpaceCode(code: number): boolean {
	return code === CC_SPACE;
}

/**
 * A Markdown reading: the writer, and what it has learned of the paragraph it
 * is in, so that a paragraph of stray backticks or `<`s is read in linear
 * time — each one asks about the rest of its paragraph, and the answer is the
 * same for all of them.
 */
interface Prose {
	readonly out: RegionReader;
	/** The paragraph last measured: from where, to the start of the blank line that ends it. */
	from: number;
	end: number;
	/** The backtick-run lengths that nothing closes before `end`. */
	readonly unclosed: Set<number>;
	/** The next `>` at or after `gtFrom`, or -1 when there is none. */
	gtFrom: number;
	gt: number;
}

/** A space, a tab or a carriage return: what a blank line holds. */
function isBlankCode(code: number): boolean {
	return code === CC_SPACE || code === CC_TAB || code === CC_RETURN;
}

/** Index of the next blank line's start at or after `from` — where a Markdown paragraph ends — or the end of the input. */
function paragraphEnd(prose: Prose, from: number): number {
	if (from >= prose.from && from < prose.end) return prose.end;
	const s = prose.out.source;
	let end = s.length;
	for (let nl = s.indexOf("\n", from); nl !== -1; nl = s.indexOf("\n", nl + 1)) {
		const next = skipWhile(s, nl + 1, isBlankCode);
		if (next >= s.length || s.charCodeAt(next) === CC_NEWLINE) {
			end = nl;
			break;
		}
	}
	prose.from = from;
	prose.end = end;
	prose.unclosed.clear();
	return end;
}

/** Index of the next `>` at or after `from`, or -1. */
function nextGreaterThan(prose: Prose, from: number): number {
	if (from < prose.gtFrom || (prose.gt !== -1 && prose.gt < from)) {
		prose.gtFrom = from;
		prose.gt = prose.out.source.indexOf(">", from);
	}
	return prose.gt;
}

/**
 * Read the fenced code block whose opening line starts at `lineStart`, when a
 * fence opens there: its lines in the dialect its info string names — script,
 * markup, or, for a language that holds no class list, text — its fences text.
 * Returns the index past its closing fence's line, or -1 when no fence opens.
 */
function lexFence(out: RegionReader, lineStart: number): number {
	const s = out.source;
	const at = skipWhile(s, lineStart, isSpaceCode);
	if (at - lineStart > 3) return -1;
	const fence = s.charCodeAt(at);
	if (fence !== CC_BACKTICK && fence !== CC_TILDE) return -1;
	const runEnd = skipWhile(s, at, (code) => code === fence);
	if (runEnd - at < 3) return -1;
	const lineEnd = s.indexOf("\n", runEnd);
	const infoEnd = lineEnd === -1 ? s.length : lineEnd;
	const info = s.slice(runEnd, infoEnd).trim();
	if (fence === CC_BACKTICK && info.includes("`")) return -1;
	const language = asciiLowercase(/^[^\s{]*/.exec(info)?.[0] ?? "");
	const contentStart = Math.min(infoEnd + 1, s.length);
	// The closing fence: the same character, at least as many, alone on its line.
	let contentEnd = s.length;
	let blockEnd = s.length;
	for (let line = contentStart; line < s.length; ) {
		const next = s.indexOf("\n", line);
		const end = next === -1 ? s.length : next;
		const start = skipWhile(s, line, isSpaceCode);
		const run = skipWhile(s, start, (code) => code === fence);
		if (start - line <= 3 && run - start >= runEnd - at && s.slice(run, end).trim() === "") {
			contentEnd = line;
			blockEnd = next === -1 ? s.length : next + 1;
			break;
		}
		line = end + 1;
	}
	if (FENCE_SCRIPT.has(language) || FENCE_JSX.has(language)) {
		lexScript(out, contentStart, contentEnd, FENCE_JSX.has(language));
	} else {
		const markup = FENCE_MARKUP.get(language);
		if (markup !== undefined) {
			out.nested(
				() => lexMarkup(out, contentStart, contentEnd, markup),
				() => out.mark(contentStart, TEXT),
			);
		}
	}
	out.mark(contentEnd, TEXT);
	return blockEnd;
}

/**
 * Read the inline code span whose backticks open at `open`: its content is
 * script, its backticks prose. Returns the index past its closing run, or
 * past the opening run when nothing in the paragraph closes it.
 */
function lexCodeSpan(prose: Prose, open: number): number {
	const { out } = prose;
	const s = out.source;
	const runEnd = skipWhile(s, open, (code) => code === CC_BACKTICK);
	const length = runEnd - open;
	const bound = paragraphEnd(prose, runEnd);
	if (prose.unclosed.has(length)) return runEnd;
	for (let close = s.indexOf("`", runEnd); close !== -1 && close < bound; ) {
		const closeEnd = skipWhile(s, close, (code) => code === CC_BACKTICK);
		if (closeEnd - close === length) {
			lexScript(out, runEnd, close, true);
			out.mark(close, TEXT);
			return closeEnd;
		}
		close = s.indexOf("`", closeEnd);
	}
	// Nothing later in the paragraph closes a run this long either.
	prose.unclosed.add(length);
	return runEnd;
}

/**
 * Read the raw HTML — a comment, a start or end tag — or, in MDX, the JSX tag
 * whose `<` is at `lt`, as far as its paragraph. Returns the index past it, or
 * -1 when it is not one, which leaves the `<` prose.
 */
function lexInlineTag(prose: Prose, lt: number, mdx: boolean): number {
	const { out } = prose;
	const s = out.source;
	// A comment is not bounded by its paragraph: it runs to its `-->`.
	if (s.startsWith("<!--", lt)) return lexHTMLComment(out, lt, s.length, TEXT);
	const closing = s.charCodeAt(lt + 1) === CC_SLASH;
	if (
		!isLetterCode(s.charCodeAt(closing ? lt + 2 : lt + 1)) &&
		!(mdx && s.charCodeAt(lt + 1) === CC_GREATER_THAN)
	) {
		return -1;
	}
	// A tag closes in its paragraph, before the next `<` opens another.
	const bound = paragraphEnd(prose, lt);
	const gt = nextGreaterThan(prose, lt);
	const lt2 = s.indexOf("<", lt + 1);
	if (gt === -1 || gt >= bound || (lt2 !== -1 && lt2 < gt)) return -1;
	const tag = out.tryRead(() => lexTag(out, lt, bound, closing || !mdx ? HTML_TAG : JSX_TAG));
	if (isFailed(tag)) return -1;
	out.mark(tag.end, TEXT);
	return tag.end;
}

/** Whether an MDX ESM block — an `import` or `export` statement — starts at the line start `at`. */
function opensESM(s: string, at: number): boolean {
	for (const word of ["import", "export"]) {
		if (!s.startsWith(word, at)) continue;
		const next = s.charCodeAt(at + word.length);
		if (isWhitespaceCode(next) || next === CC_BRACE_OPEN || next === CC_STAR) return true;
	}
	return false;
}

/**
 * Read a Markdown file — MDX when `mdx` — as prose, with its fenced code
 * blocks, inline code spans and raw HTML; in MDX also its ESM blocks, its JSX
 * tags and its `{…}` expressions.
 */
export function lexMarkdown(out: RegionReader, mdx: boolean): void {
	const s = out.source;
	const prose: Prose = { out, from: 0, end: 0, unclosed: new Set(), gtFrom: s.length + 1, gt: -1 };
	out.mark(0, TEXT);
	let lineStart = true;
	let i = 0;
	while (i < s.length) {
		if (lineStart) {
			lineStart = false;
			const fenceEnd = lexFence(out, i);
			if (fenceEnd !== -1) {
				i = fenceEnd;
				lineStart = true;
				continue;
			}
			if (mdx && opensESM(s, i)) {
				const end = paragraphEnd(prose, i);
				lexScript(out, i, end, true);
				out.mark(end, TEXT);
				i = end;
				continue;
			}
		}
		const code = s.charCodeAt(i);
		if (code === CC_NEWLINE) {
			lineStart = true;
			i++;
		} else if (code === CC_BACKSLASH) {
			i += 2;
		} else if (code === CC_BACKTICK) {
			i = lexCodeSpan(prose, i);
		} else if (code === CC_LESS_THAN) {
			const end = lexInlineTag(prose, i, mdx);
			i = end === -1 ? i + 1 : end;
		} else if (mdx && code === CC_BRACE_OPEN) {
			i = lexExpression(out, i, s.length, { jsx: true, next: TEXT });
		} else {
			i++;
		}
	}
}
