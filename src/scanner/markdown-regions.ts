// ---------------------------------------------------------------------------
// Markdown regions — prose, with the code and markup it holds
// ---------------------------------------------------------------------------
// Markdown is prose, with fenced code blocks read in the language their info
// string names, inline code spans read as script, and raw HTML read as markup;
// MDX adds its ESM blocks, its JSX tags and its `{…}` expressions. A tag its
// paragraph does not close is prose.
//
// What opens and closes a fenced block ({@link fenceAt}, {@link closesFence})
// is exported, so another reader of Markdown splits prose from code by the
// scanner's rule rather than a copy of it.
//
// A line ends at `\n`, a `\r\n`'s `\r` being space on it. A lone `\r` —
// CommonMark's third line ending, which no editor writes today — ends none
// here, nor does U+2028, which Markdown does not break a line at.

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
import { type Dialect, dialectOfLanguage } from "./dialects.js";
import { isFailed, lexHTMLComment, type RegionReader, TEXT } from "./region-reader.js";
import { HTML_TAG } from "./markup-regions.js";
import { lexExpression, lexJSXTag, lexScript, lexTag } from "./script-regions.js";

/** How a Markdown dialect writes what is not prose. */
export interface MarkdownSpec {
	/**
	 * Whether a start tag in its prose is read as JSX's, whose `<>` opens a
	 * fragment, rather than as HTML's. An end tag is read as HTML's in both.
	 */
	readonly jsxTags: boolean;
	/** Whether an `import` or `export` at a line's start opens a block of script. */
	readonly esm: boolean;
	/** Whether a `{` in its prose opens an expression, with JSX elements in it. */
	readonly expressions: boolean;
}

/** A reading of `source[from, to)` of a file written in another dialect: a fenced block's lines. */
export type RangeReader = (out: RegionReader, from: number, to: number) => void;

/**
 * How a dialect's code is read inside a Markdown file — its row's, in
 * dialect-registry.ts — or null where it is text. Handed to {@link lexMarkdown}
 * by the registry rather than imported from it, since the registry imports
 * this module.
 */
export type EmbeddedReading = (dialect: Dialect) => RangeReader | null;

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

/** The opening fence of a fenced code block: its character, how many, and its info string. */
export interface Fence {
	readonly char: number;
	readonly length: number;
	readonly info: string;
}

/**
 * The fence that opens a fenced code block on the line starting at
 * `lineStart`: up to three spaces, then three or more backticks or tildes, then
 * its info string, which a backtick fence's holds no backtick in. Null when no
 * fence opens there.
 */
export function fenceAt(source: string, lineStart: number): Fence | null {
	const at = skipWhile(source, lineStart, isSpaceCode);
	if (at - lineStart > 3) return null;
	const char = source.charCodeAt(at);
	if (char !== CC_BACKTICK && char !== CC_TILDE) return null;
	const runEnd = skipWhile(source, at, (code) => code === char);
	if (runEnd - at < 3) return null;
	const lineEnd = source.indexOf("\n", runEnd);
	const info = source.slice(runEnd, lineEnd === -1 ? source.length : lineEnd).trim();
	if (char === CC_BACKTICK && info.includes("`")) return null;
	return { char, length: runEnd - at, info };
}

/** Whether the line starting at `lineStart` closes the block `open` opened: up to three spaces, then at least as many of its character, alone on the line. */
export function closesFence(source: string, lineStart: number, open: Fence): boolean {
	const next = source.indexOf("\n", lineStart);
	const end = next === -1 ? source.length : next;
	const start = skipWhile(source, lineStart, isSpaceCode);
	const run = skipWhile(source, start, (code) => code === open.char);
	return (
		start - lineStart <= 3 && run - start >= open.length && source.slice(run, end).trim() === ""
	);
}

/**
 * Read the fenced code block whose opening line starts at `lineStart`, when a
 * fence opens there: its lines in the dialect its info string names
 * (dialects.ts), as that dialect's row reads its code inside another file
 * (`embedded`), and text where the row reads none; its fences text.
 * Returns the index past its closing fence's line, or -1 when no fence opens.
 */
function lexFence(out: RegionReader, lineStart: number, embedded: EmbeddedReading): number {
	const s = out.source;
	const open = fenceAt(s, lineStart);
	if (open === null) return -1;
	const language = asciiLowercase(/^[^\s{]*/.exec(open.info)?.[0] ?? "");
	const lineEnd = s.indexOf("\n", lineStart);
	const contentStart = lineEnd === -1 ? s.length : lineEnd + 1;
	let contentEnd = s.length;
	let blockEnd = s.length;
	for (let line = contentStart; line < s.length; ) {
		const next = s.indexOf("\n", line);
		if (closesFence(s, line, open)) {
			contentEnd = line;
			blockEnd = next === -1 ? s.length : next + 1;
			break;
		}
		line = (next === -1 ? s.length : next) + 1;
	}
	// A fence that names no language is JavaScript.
	embedded(language === "" ? "jsx" : dialectOfLanguage(language))?.(out, contentStart, contentEnd);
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
function lexInlineTag(prose: Prose, lt: number, markdown: MarkdownSpec): number {
	const { out } = prose;
	const s = out.source;
	// A comment is not bounded by its paragraph: it runs to its `-->`.
	if (s.startsWith("<!--", lt)) return lexHTMLComment(out, lt, s.length, TEXT);
	const closing = s.charCodeAt(lt + 1) === CC_SLASH;
	if (
		!isLetterCode(s.charCodeAt(closing ? lt + 2 : lt + 1)) &&
		!(markdown.jsxTags && s.charCodeAt(lt + 1) === CC_GREATER_THAN)
	) {
		return -1;
	}
	// A tag closes in its paragraph, before the next `<` opens another.
	const bound = paragraphEnd(prose, lt);
	const gt = nextGreaterThan(prose, lt);
	const lt2 = s.indexOf("<", lt + 1);
	if (gt === -1 || gt >= bound || (lt2 !== -1 && lt2 < gt)) return -1;
	const tag = out.tryRead(() =>
		closing || !markdown.jsxTags ? lexTag(out, lt, bound, HTML_TAG) : lexJSXTag(out, lt, bound),
	);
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
 * Read a Markdown file in the dialect `markdown`: prose, with its fenced code
 * blocks, each read as `embedded` says of its language, inline code spans and
 * raw HTML, and what else the dialect writes.
 */
export function lexMarkdown(
	out: RegionReader,
	markdown: MarkdownSpec,
	embedded: EmbeddedReading,
): void {
	const s = out.source;
	const prose: Prose = { out, from: 0, end: 0, unclosed: new Set(), gtFrom: s.length + 1, gt: -1 };
	out.mark(0, TEXT);
	let lineStart = true;
	let i = 0;
	while (i < s.length) {
		if (lineStart) {
			lineStart = false;
			const fenceEnd = lexFence(out, i, embedded);
			if (fenceEnd !== -1) {
				i = fenceEnd;
				lineStart = true;
				continue;
			}
			if (markdown.esm && opensESM(s, i)) {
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
			const end = lexInlineTag(prose, i, markdown);
			i = end === -1 ? i + 1 : end;
		} else if (markdown.expressions && code === CC_BRACE_OPEN) {
			i = lexExpression(out, i, s.length, { jsx: true, next: TEXT });
		} else {
			i++;
		}
	}
}
