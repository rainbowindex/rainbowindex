/**
 * The grammar of a `@font` face's descriptors: how the text `@font` holds for a
 * face's `weight`, `style`, `unicode-range` and source, and for a slot's
 * `metrics`, is read into the types of fonts/model.ts. Every reader of that
 * text reads it here, so each rule of the face grammar is stated once.
 *
 * Pure, and silent: each reader answers what the text names, or null when it
 * names nothing, and the directive that asked says why.
 */

import { asciiLowercase, isQuoteCode } from "../chars.js";
import { trimCSSWhitespace } from "../css/whitespace.js";
import { wholeCall } from "../css/calls.js";
import { unescapeString, unquote } from "../css/escape.js";
import { readURL } from "../css/imports.js";
import { VALUE_TEXT } from "../css/lexer.js";
import { readFontWeight, readNumber } from "../css/numbers.js";
import { splitTopLevel, topLevelCSSWords } from "../css/top-level.js";
import type {
	FaceStyle,
	FaceWeight,
	FontMetricsConfig,
	StyleKeyword,
	WeightSpan,
} from "./model.js";

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

/** How a descriptor's words are cut: at a list's commas too. */
const LIST_WORDS = { separators: "," };

/**
 * Whether a face descriptor holds a call among its words (css/top-level.ts,
 * css/calls.ts): `var(--w)`, `--theme(--weight-book inline)`. A call is
 * compiled where the face is written, so what it names is the browser's to know.
 */
function holdsCall(text: string): boolean {
	return topLevelCSSWords(text, LIST_WORDS).some((word) => wholeCall(word) !== null);
}

// ---------------------------------------------------------------------------
// weight: <weight> [<weight>] [, …]
// ---------------------------------------------------------------------------

/**
 * The spans a weight with no call covers, in the order written. `"300 900"` is
 * one span (a variable range, read either way round), `"400, 700"` two, and
 * `"400"` one span of one weight. `normal` and `bold` are 400 and 700, as CSS
 * reads them. A part that names no weight is skipped, an empty one too, so the
 * trailing comma of `400,700,` is not a weight of zero.
 *
 * A weight is a number from 1 to 1000, or `normal` / `bold` (css/numbers.ts).
 */
function weightSpans(text: string): WeightSpan[] {
	const spans: WeightSpan[] = [];
	for (const part of splitTopLevel(text, ",", VALUE_TEXT)) {
		const [first = "", second] = topLevelCSSWords(part);
		const a = readFontWeight(first);
		if (a === null) continue;
		const b = second === undefined ? a : (readFontWeight(second) ?? a);
		spans.push(a <= b ? { min: a, max: b } : { min: b, max: a });
	}
	return spans;
}

/**
 * A face's `weight`, read once where `@font` is: the descriptor as written and
 * the spans it covers ({@link weightSpans}), or null when the text names no
 * weight.
 *
 * A weight that holds a call ({@link holdsCall}) names a weight the browser
 * reads, and covers no span this can read, wherever the call stands: `400
 * var(--w)` is no span of 400, which the weight check would hold a face to
 * that may cover 700. A file face's `@font-face` compiles the call, and the
 * slot's builder refuses one on a Google face, whose weight goes into a URL.
 */
export function readFaceWeight(text: string): FaceWeight | null {
	if (holdsCall(text)) return { text, spans: [] };
	const spans = weightSpans(text);
	return spans.length > 0 ? { text, spans } : null;
}

// ---------------------------------------------------------------------------
// style: normal | italic | normal italic | oblique … | auto | a call
// ---------------------------------------------------------------------------

const isStyleKeyword = (word: string): word is StyleKeyword =>
	word === "normal" || word === "italic";

/**
 * A face's `style`, read once where `@font` is: the keywords it names, in the
 * order written, or one descriptor CSS reads whole (`oblique` and its angles,
 * `auto`, or a call). Null when the text names no style.
 */
export function readFaceStyle(text: string): FaceStyle | null {
	const words = topLevelCSSWords(text);
	if (words.length > 0 && words.every(isStyleKeyword)) return { kind: "keywords", words };
	if (words[0] === "oblique" || (words.length === 1 && words[0] === "auto") || holdsCall(text)) {
		return { kind: "descriptor", text };
	}
	return null;
}

// ---------------------------------------------------------------------------
// unicode-range: U+<hex>[-<hex>] [, …]
// ---------------------------------------------------------------------------

/** What {@link unicodeRangeKey} reads for a face with no `unicode-range`: CSS's initial value, every character. */
export const EVERY_CHARACTER = "0-10ffff";

const UNICODE_RANGE_PART = /^u\+([\da-f?]{1,6})(?:-([\da-f]{1,6}))?$/i;

/** One end of a `unicode-range` part in one spelling: wildcards filled in, no leading zeros. */
const codePoint = (hex: string, wildcard: string): string =>
	asciiLowercase(hex.replaceAll("?", wildcard)).replace(/^0+(?=.)/, "");

/**
 * A face's `unicode-range` as the code points it names, the key two faces'
 * ranges are compared by: `U+0-FF`, `u+0000-00ff` and `U+??` are one range, a
 * list is one range in any order, and a face with none covers
 * {@link EVERY_CHARACTER}. A part that names none stays as written.
 */
export function unicodeRangeKey(unicodeRange: string | undefined): string {
	if (!unicodeRange) return EVERY_CHARACTER;
	const parts = unicodeRange
		.split(",")
		.map((part) =>
			trimCSSWhitespace(part).replace(
				UNICODE_RANGE_PART,
				(_, from: string, to: string = from) => `${codePoint(from, "0")}-${codePoint(to, "f")}`,
			),
		);
	return parts.sort().join(",");
}

// ---------------------------------------------------------------------------
// metrics: none | "<local font>" | ["<local font>"] N N N N
// ---------------------------------------------------------------------------

/** A word of a fallback's name: a string's contents with its escapes resolved, any other word without its quotes. */
function nameWord(word: string): string {
	if (!isQuoteCode(word.charCodeAt(0))) return unquote(word);
	const closed = word.length > 1 && word.charCodeAt(word.length - 1) === word.charCodeAt(0);
	return unescapeString(word.slice(1, closed ? -1 : undefined));
}

/**
 * A slot's `metrics` as one arm of the config, or null when it is not one:
 * `none`, or an optional local font's name followed by no number (`auto`) or
 * by four (`manual`). A string is one word, quotes included, with whatever
 * touches it (css/top-level.ts).
 */
export function readMetrics(text: string): FontMetricsConfig | null {
	if (asciiLowercase(text) === "none") return { kind: "none" };
	const familyParts: string[] = [];
	const nums: number[] = [];
	for (const word of topLevelCSSWords(text)) {
		const n = readNumber(word);
		if (n === null) {
			if (nums.length > 0) return null;
			familyParts.push(nameWord(word));
		} else {
			nums.push(n);
		}
	}
	const fallbackName = trimCSSWhitespace(familyParts.join(" "));
	if ((nums.length !== 0 && nums.length !== 4) || (familyParts.length > 0 && fallbackName === "")) {
		return null;
	}
	const fallback = fallbackName ? { fallback: fallbackName } : {};
	if (nums.length === 4) {
		const [sizeAdjust, ascent, descent, lineGap] = nums;
		return { kind: "manual", ...fallback, sizeAdjust, ascent, descent, lineGap };
	}
	return { kind: "auto", ...fallback };
}

// ---------------------------------------------------------------------------
// A face's source: face: url(<src>) | "<src>", or a face block's src:
// ---------------------------------------------------------------------------

/** A `face:` value CSS can read: `url(…)` or a string. A bare path is not a component value. */
const CSS_FACE_VALUE_RE = /^(?:url\(|["'])/i;

/** A face's source as `@font` holds it: `url("/a.woff2")` is `/a.woff2`, and anything else keeps its quotes stripped. */
export function faceSource(value: string): string {
	const text = trimCSSWhitespace(value);
	const { target, nextIndex } = readURL(text, 0);
	return target !== null && nextIndex === text.length ? target : unquote(text);
}

/**
 * The source a `face:` declaration states ({@link faceSource}), or null when
 * CSS can't read its value, trimmed, as one: a `url(…)` or a string is a
 * component value, and a bare path is not.
 */
export function faceDeclarationSource(value: string): string | null {
	return CSS_FACE_VALUE_RE.test(value) ? faceSource(value) : null;
}

/**
 * Whether a face's source is one a `@font-face` can load: a path, starting
 * with `/` or `.`, or a URL, starting with `http`. A local face with any other
 * source is skipped (RI-1201).
 */
export function isPathOrURL(src: string): boolean {
	return src.startsWith("/") || src.startsWith("http") || src.startsWith(".");
}
