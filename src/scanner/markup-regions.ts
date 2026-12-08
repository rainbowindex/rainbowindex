// ---------------------------------------------------------------------------
// Markup regions — HTML, Vue, Svelte and Astro
// ---------------------------------------------------------------------------
// Markup's text, comments and tags — each tag read by its dialect's grammar
// (script-regions.ts' `lexTag`), each attribute value a literal by the markup
// rule; the script a `<script>` block and an Astro frontmatter hold; and the
// expressions each dialect writes in its text and its attributes, as its row
// of {@link MARKUPS} says.

import {
	CC_BANG,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_LESS_THAN,
	CC_QUESTION,
	CC_SLASH,
	asciiLowercase,
	isLetterCode,
	isWhitespaceCode,
} from "../chars.js";
import { type Markup, scriptElementReadsJSX } from "./dialects.js";
import {
	CODE,
	indexOfBefore,
	isFailed,
	lexHTMLComment,
	nextTurn,
	type RegionReader,
	TAG,
	TEXT,
	TEXT_TURNS,
} from "./region-reader.js";
import { lexExpression, lexScript, lexTag, type TagGrammar } from "./script-regions.js";

/**
 * Index of the first end tag of the element `name` — `</script`, in any case —
 * at or after `from` in `s`, or -1: what closes a raw-text element, whose
 * content no tag opens in.
 */
function indexOfEndTag(s: string, name: string, from: number): number {
	const needle = `</${name}`;
	for (let i = s.indexOf("<", from); i !== -1; i = s.indexOf("<", i + 1)) {
		if (asciiLowercase(s.slice(i, i + needle.length)) === needle) return i;
	}
	return -1;
}

/** A name in a markup tag — the tag's or an attribute's — as the tag is read: anything but space, `=`, `>` and `/`. */
const MARKUP_NAME_RE = /[^\t\n\v\f\r =>/]+/y;
/** A name in a dialect whose `{…}` is an expression, which ends one too. */
const BRACED_MARKUP_NAME_RE = /[^\t\n\v\f\r =>/{]+/y;

/** How HTML writes a tag: each value a literal, and no `{…}` an expression. */
export const HTML_TAG: TagGrammar = {
	isSpace: isWhitespaceCode,
	name: MARKUP_NAME_RE,
	braces: "none",
	jsx: false,
	strict: false,
};

/** How a markup dialect writes its tags and the expressions in its text. */
export interface MarkupSpec {
	readonly tag: TagGrammar;
	/**
	 * The expression its text writes, when it writes one: its opening
	 * delimiter's length — Vue's `{{ … }}` or Svelte's and Astro's `{ … }` —
	 * and whether JSX elements stand in it.
	 */
	readonly text: { readonly opener: 1 | 2; readonly jsx: boolean } | null;
	/** Whether `{/` in its text ends a block — Svelte's `{/if}` — whose `/` opens no regular expression. */
	readonly blockEnds: boolean;
}

/**
 * How each markup dialect is read. Vue writes HTML's tags: its bindings are
 * quoted values. Svelte's `{…}` is an expression as an attribute, as a value
 * and inside a quoted value; Astro's as an attribute and as a value, with JSX
 * elements in it.
 */
export const MARKUPS: Readonly<Record<Markup, MarkupSpec>> = {
	html: { tag: HTML_TAG, text: null, blockEnds: false },
	vue: { tag: HTML_TAG, text: { opener: 2, jsx: false }, blockEnds: false },
	svelte: {
		tag: { ...HTML_TAG, name: BRACED_MARKUP_NAME_RE, braces: "quoted" },
		text: { opener: 1, jsx: false },
		blockEnds: true,
	},
	astro: {
		tag: { ...HTML_TAG, name: BRACED_MARKUP_NAME_RE, braces: "values", jsx: true },
		text: { opener: 1, jsx: true },
		blockEnds: false,
	},
};

/** A start tag's `lang` or `type` attribute, and its value past any `/`. */
const SCRIPT_LANGUAGE_RE = /[\s"'](?:lang|type)\s*=\s*["']?(?:[^"'\s>]*\/)?([^"'\s>/]*)/i;

/**
 * The language the `<script>` start tag `s[lt, end)` names — its `lang`, or
 * its `type`'s subtype, `text/babel`'s `babel` — lower case, or "" for none.
 */
function scriptLanguage(s: string, lt: number, end: number): string {
	return asciiLowercase(SCRIPT_LANGUAGE_RE.exec(s.slice(lt, end))?.[1] ?? "");
}

/**
 * Read `source[from, to)` as markup: text, with comments, tags, the script
 * blocks a `<script>` holds, and the expressions its dialect writes in its
 * text.
 */
export function lexMarkup(out: RegionReader, from: number, to: number, markup: MarkupSpec): void {
	const s = out.source;
	const { text } = markup;
	out.mark(from, TEXT);
	let i = from;
	while (i < to) {
		i = nextTurn(TEXT_TURNS, s, i, to);
		if (i >= to) break;
		const code = s.charCodeAt(i);
		if (code === CC_LESS_THAN) {
			const next = s.charCodeAt(i + 1);
			if (s.startsWith("<!--", i)) {
				i = lexHTMLComment(out, i, to, TEXT);
				continue;
			}
			if (next === CC_BANG || next === CC_QUESTION) {
				const gt = indexOfBefore(s, ">", i, to);
				const end = gt === -1 ? to : gt + 1;
				out.mark(i, TAG);
				out.mark(end, TEXT);
				i = end;
				continue;
			}
			const closing = next === CC_SLASH;
			if (!isLetterCode(s.charCodeAt(closing ? i + 2 : i + 1))) {
				i++;
				continue;
			}
			const tag = lexTag(out, i, to, markup.tag);
			if (isFailed(tag)) {
				// A tag that never closes runs to the end, what it marked kept.
				out.mark(to, TEXT);
				break;
			}
			const { end } = tag;
			out.mark(end, TEXT);
			const name = asciiLowercase(tag.name);
			if ((name === "script" || name === "style") && !tag.selfClosing) {
				const close = indexOfEndTag(s, name, end);
				const contentEnd = close === -1 || close > to ? to : close;
				if (name === "script") {
					lexScript(out, end, contentEnd, scriptElementReadsJSX(scriptLanguage(s, i, end)));
					out.mark(contentEnd, TEXT);
				}
				i = contentEnd;
				continue;
			}
			i = end;
			continue;
		}
		if (code === CC_BRACE_OPEN && text !== null) {
			if (text.opener === 2) {
				if (s.charCodeAt(i + 1) === CC_BRACE_OPEN) {
					const closed = lexExpression(out, i, to, { jsx: text.jsx, next: CODE, opener: 2 });
					const end = s.charCodeAt(closed) === CC_BRACE_CLOSE ? closed + 1 : closed;
					out.mark(end, TEXT);
					i = end;
					continue;
				}
			} else if (markup.blockEnds && s.charCodeAt(i + 1) === CC_SLASH) {
				const close = indexOfBefore(s, "}", i, to);
				const end = close === -1 ? to : close + 1;
				out.mark(i, CODE);
				out.mark(end, TEXT);
				i = end;
				continue;
			} else {
				i = lexExpression(out, i, to, { jsx: text.jsx, next: TEXT });
				continue;
			}
		}
		i++;
	}
}

/**
 * End of an `.astro` frontmatter block, or 0 when there is none.
 *
 * The fences are `---` on their own lines at the very top of the file. Anything
 * else — a `---` inside markup, an `<hr>`-ish separator in prose — is body, so
 * the opening fence has to be the first thing in the file and the closing one
 * has to start its own line. A line ends at `\n`, a `\r\n`'s `\r` being space
 * on it: a lone `\r` or U+2028, which no editor ends an Astro line with, ends
 * none here.
 */
function astroFrontmatterEnd(content: string): number {
	if (!content.startsWith("---")) return 0;
	const afterOpen = content.indexOf("\n");
	if (afterOpen === -1) return 0;
	for (let i = afterOpen; i !== -1; i = content.indexOf("\n", i + 1)) {
		if (!content.startsWith("---", i + 1)) continue;
		// The closing fence is alone on its line; `----` or `--- x` is not one.
		// `i + 4` is past the newline and the three dashes.
		const lineEnd = content.indexOf("\n", i + 1);
		const rest = lineEnd === -1 ? content.slice(i + 4) : content.slice(i + 4, lineEnd);
		if (rest.trim() === "") return i + 4;
	}
	return 0;
}

/** Read an `.astro` file: the component's script its frontmatter holds, then its markup. */
export function lexAstro(out: RegionReader): void {
	const s = out.source;
	const end = astroFrontmatterEnd(s);
	if (end > 0) {
		// The fences are prose; what is between them is the component's script.
		out.mark(0, TEXT);
		lexScript(out, 3, end - 3, false);
		out.mark(end - 3, TEXT);
	}
	lexMarkup(out, end, s.length, MARKUPS.astro);
}
