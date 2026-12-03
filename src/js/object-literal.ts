// ---------------------------------------------------------------------------
// Object literals — the entries of a config object, by path
// ---------------------------------------------------------------------------
// `cva()`, `tv()` and `recipe()` take a config whose shape says what each
// value is: `variants.size.sm` is a class list and `defaultVariants.size` a
// variant name. Reading the config as one object literal, entry by entry with
// its path, is what lets the variant-helper collector route every value once —
// where a regex per key drove the same text five times and could not tell a
// `class:` inside `compoundVariants` from one at the top.

import {
	CC_BRACE_OPEN,
	CC_BRACKET_OPEN,
	CC_QUOTE_DOUBLE,
	CC_QUOTE_SINGLE,
	isJSIdentifierCode,
	skipWhile,
} from "../chars.js";
import type { ScriptText } from "./cursor.js";
import {
	closingQuote,
	findMatchingBracket,
	isObjectKeyAt,
	nextCodeIndex,
	skipTrivia,
	splitTopLevelArgs,
} from "./scan.js";

/** One `key: value` entry of an object literal, at any depth. */
export interface ObjectEntry {
	/** The keys down to this entry, outermost first; an array element between
	 *  two keys contributes `[]`: `["compoundVariants", "[]", "class"]`. */
	readonly path: readonly string[];
	/** The key's text, without its quotes. */
	readonly key: string;
	/** [start, end) of the key's text in the source, absolute. */
	readonly keyStart: number;
	readonly keyEnd: number;
	/** [start, end) of the value's text in the source, absolute, trimmed. */
	readonly valueStart: number;
	readonly valueEnd: number;
}

/**
 * Each `key: value` entry of the object literal that opens `source[from, to)`,
 * handed to `visit` with its path, in the file's offsets. Returning true from
 * `visit` descends: the entries of a value that is an object literal are visited
 * next, under this entry's path, and so are the entries of every object literal
 * in a value that is an array. Any other value is left to the visitor.
 *
 * A spread, a shorthand property, a method and a computed key are not entries
 * and are skipped; an object that never closes is read to `to`.
 */
export function readObjectLiteral(
	text: ScriptText,
	from: number,
	to: number,
	visit: (entry: ObjectEntry) => boolean | undefined,
): void {
	readEntries(text, skipTrivia(text.source, from), to, [], visit);
}

/** The entries of the object literal opening at `open`, under `path`. */
function readEntries(
	text: ScriptText,
	open: number,
	to: number,
	path: readonly string[],
	visit: (entry: ObjectEntry) => boolean | undefined,
): void {
	const { source, jsx } = text;
	if (source.charCodeAt(open) !== CC_BRACE_OPEN) return;
	const close = findMatchingBracket(source, open, to, jsx);
	for (const part of splitTopLevelArgs(source, open + 1, close === -1 ? to : close, jsx)) {
		const entry = readObjectEntry(text, part.start, part.end, path);
		if (entry === null || !visit(entry)) continue;
		const opener = source.charCodeAt(entry.valueStart);
		if (opener === CC_BRACE_OPEN) {
			readEntries(text, entry.valueStart, entry.valueEnd, entry.path, visit);
		} else if (opener === CC_BRACKET_OPEN) {
			readElements(text, entry.valueStart, entry.valueEnd, entry.path, visit);
		}
	}
}

/** The entries of every object literal that is an element of the array literal opening at `open`. */
function readElements(
	text: ScriptText,
	open: number,
	to: number,
	path: readonly string[],
	visit: (entry: ObjectEntry) => boolean | undefined,
): void {
	const { source, jsx } = text;
	const close = findMatchingBracket(source, open, to, jsx);
	const elementPath = [...path, "[]"];
	for (const element of splitTopLevelArgs(source, open + 1, close === -1 ? to : close, jsx)) {
		if (source.charCodeAt(element.start) !== CC_BRACE_OPEN) continue;
		readEntries(text, element.start, element.end, elementPath, visit);
	}
}

/** The entry `text.source[from, to)` spells, or null when it is not a `key: value`. */
function readObjectEntry(
	{ source }: ScriptText,
	from: number,
	to: number,
	path: readonly string[],
): ObjectEntry | null {
	// A comment before the key is the previous entry's trailing one, or this
	// entry's own leading one; either way it is not the key.
	let keyStart = skipTrivia(source, from);
	let i = keyStart;
	let keyEnd: number;
	const first = source.charCodeAt(keyStart);
	if (first === CC_QUOTE_DOUBLE || first === CC_QUOTE_SINGLE) {
		const close = closingQuote(source, keyStart, to);
		if (close === -1) return null;
		// The key's span is its text, between the quotes.
		keyStart += 1;
		keyEnd = close;
		i = close + 1;
	} else if (isJSIdentifierCode(first)) {
		// A bare key: an identifier, or a number.
		i = skipWhile(source, i, isJSIdentifierCode);
		keyEnd = i;
	} else {
		return null;
	}
	const key = source.slice(keyStart, keyEnd);
	// The entry opens the part, so what it spells is a key when a `:` follows,
	// the one test every reader of a key makes (js-scan.ts).
	if (!isObjectKeyAt(source, from - 1, i, from, to)) return null;
	const valueStart = skipTrivia(source, nextCodeIndex(source, i, to) + 1);
	if (valueStart >= to) return null;
	return {
		path: [...path, key],
		key,
		keyStart,
		keyEnd,
		valueStart,
		valueEnd: to,
	};
}
