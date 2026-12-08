/**
 * JSON with comments — the dialect `tsconfig.json` is written in, and the one
 * `rainbowindex.json` is read in too, so a file a project writes by hand can
 * carry the comment that says why a field is set. IO-free, and a reader of
 * its own: how a stylesheet's comments and strings read has no say in how a
 * config does.
 */

import {
	CC_BACKSLASH,
	CC_BRACE_CLOSE,
	CC_BRACKET_CLOSE,
	CC_COMMA,
	CC_QUOTE_DOUBLE,
	CC_SLASH,
	CC_STAR,
	isCSSLineBreak,
	isWhitespaceCode,
	skipWhile,
} from "./chars.js";
import { stripBOM } from "./io.js";

/**
 * A JSON-with-comments text, read: `//` and `/* *\/` comments, a comma before
 * a closing `}` or `]`, and a byte-order mark at the start, with string
 * contents left exactly as written. `undefined` for a text that is not one,
 * which each caller reads its own way — a tsconfig as one that says nothing, a
 * `rainbowindex.json` as one that cannot be used.
 */
export function parseJSONC(text: string): unknown {
	try {
		return JSON.parse(plainJSON(stripBOM(text)));
	} catch {
		return undefined;
	}
}

/**
 * Whether a parsed value is a JSON object — not `null`, not an array: the test
 * every reader of a parsed file holds a value to before it reads a field.
 */
export function isJSONObject(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A JSONC text read as an object ({@link parseJSONC}, {@link isJSONObject}):
 * `undefined` for no text, a text that is not JSONC, and one whose value is
 * anything but an object — for a file whose fields a reader reads, where each
 * of those is a file that says nothing.
 */
export function parseJSONCObject(
	text: string | undefined,
): Readonly<Record<string, unknown>> | undefined {
	const value = text === undefined ? undefined : parseJSONC(text);
	return isJSONObject(value) ? value : undefined;
}

/**
 * `text` as `JSON.parse` takes it. A comment is taken out: a `/* *\/` one,
 * closed or running to the end, leaves one space, and a `//` one runs to the
 * next line feed, carriage return or form feed and leaves nothing. A comma
 * that only whitespace separates from a closing `}` or `]` is dropped. A `"`
 * string is copied as written, escapes and all; nothing else opens one, since
 * anything else that would — a `'` — is a text `JSON.parse` refuses.
 */
function plainJSON(text: string): string {
	let out = "";
	// Where in `out` the last comma stands, while only whitespace follows it.
	let comma = -1;
	let i = 0;
	while (i < text.length) {
		const code = text.charCodeAt(i);
		if (code === CC_SLASH && text.charCodeAt(i + 1) === CC_STAR) {
			const close = text.indexOf("*/", i + 2);
			i = close === -1 ? text.length : close + 2;
			out += " ";
			continue;
		}
		if (code === CC_SLASH && text.charCodeAt(i + 1) === CC_SLASH) {
			i = skipWhile(text, i + 2, (next) => !isCSSLineBreak(next));
			continue;
		}
		if ((code === CC_BRACE_CLOSE || code === CC_BRACKET_CLOSE) && comma !== -1) {
			out = out.slice(0, comma) + out.slice(comma + 1);
		}
		if (code === CC_COMMA) comma = out.length;
		else if (!isWhitespaceCode(code)) comma = -1;
		const end = code === CC_QUOTE_DOUBLE ? stringEnd(text, i) : i + 1;
		out += text.slice(i, end);
		i = end;
	}
	return out;
}

/** Where the `"` string opening at `start` ends: past its closing quote, or at the end of the text. */
function stringEnd(text: string, start: number): number {
	let i = start + 1;
	while (i < text.length) {
		const code = text.charCodeAt(i);
		if (code === CC_QUOTE_DOUBLE) return i + 1;
		i += code === CC_BACKSLASH ? 2 : 1;
	}
	return text.length;
}
