/**
 * JSON with comments — the dialect `tsconfig.json` is written in, and the one
 * `rainbowindex.json` is read in too, so a file a project writes by hand can
 * carry the comment that says why a field is set. IO-free.
 */

import { isWhitespaceCode, skipWhile } from "./chars.js";
import { stripDirectiveComments } from "./css/comments.js";
import { stopsAt, VALUE_TEXT, walk } from "./css/lexer.js";
import { stripBOM } from "./io.js";

/**
 * A JSON-with-comments text, read: `//` and `/* *\/` comments, a comma before
 * a closing `}` or `]`, and a byte-order mark at the start, with string
 * contents left exactly as written. `undefined` for a text that is not one,
 * which each caller reads its own way — a tsconfig as one that says nothing, a
 * `rainbowindex.json` as one that cannot be used.
 */
export function parseJSONC(text: string): unknown {
	// JSON with comments lexes as directive text does: `//` opens a comment
	// anywhere outside a string — the lexer's one other condition, parentheses,
	// never holds outside a JSON string — a string's quote is `"`, and a `'` or a
	// raw line break that would end a string differently in CSS is already a text
	// `JSON.parse` refuses.
	const plain = withoutTrailingCommas(stripDirectiveComments(stripBOM(text)));
	try {
		return JSON.parse(plain);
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

const COMMA = stopsAt(",");

/** The text without each comma that stands, after whitespace, before a closing `}` or `]`. */
function withoutTrailingCommas(text: string): string {
	let out = "";
	let at = 0;
	walk(
		text,
		0,
		(_code, i) => {
			const next = text[skipWhile(text, i + 1, isWhitespaceCode)];
			if (next === "}" || next === "]") {
				out += text.slice(at, i);
				at = i + 1;
			}
		},
		{ ...VALUE_TEXT, stops: COMMA },
	);
	return at === 0 ? text : out + text.slice(at);
}
