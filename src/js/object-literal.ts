// ---------------------------------------------------------------------------
// Object literals — the entries of an object, by path
// ---------------------------------------------------------------------------
// `cva()`, `tv()` and `recipe()` take a config whose shape says what each
// value is: `variants.size.sm` is a class list and `defaultVariants.size` a
// variant name. What an object literal is made of is read here, on the lexer
// (cursor.ts' `CodeCursor`), in one pass: a bracket the walk stands in is an
// {@link EntryFrame}, which knows the key of the entry it is in, and a key is
// told by {@link entryKey}. The expression collectors (scanner/expression.ts)
// keep the same frame per bracket and ask the same question of a word or a
// string, so a key is a key to every reader of one.

import {
	CC_BRACE_OPEN,
	CC_BRACKET_OPEN,
	CC_COMMA,
	isUnicodeSpaceCode,
	skipWhileBack,
} from "../chars.js";
import { CodeCursor, type ScriptText } from "./cursor.js";
import { isObjectKeyAt, skipTrivia } from "./scan.js";

/** A bracket a walk over an expression stands in. */
export interface EntryFrame {
	/** Whether it is a `{`, whose comma-separated words are entries. */
	readonly brace: boolean;
	/** The key of the entry the walk is in, for a `{`: the last word or string that opened one. */
	key: string | null;
}

/**
 * The key the word or string `cursor` stands on is, in an expression
 * `[from, to)` — its text, without the quotes — or null when it is none: it
 * opens an entry and a `:` follows ({@link isObjectKeyAt}). A string its line
 * cut off is no key.
 */
export function entryKey(
	cursor: CodeCursor,
	source: string,
	from: number,
	to: number,
): string | null {
	const { kind, start, end, before } = cursor;
	if (kind === "word") {
		return isObjectKeyAt(source, before, end, from, to) ? source.slice(start, end) : null;
	}
	if (kind === "quoted" && cursor.terminated && isObjectKeyAt(source, before, end, from, to)) {
		return source.slice(start + 1, end - 1);
	}
	return null;
}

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

/** What {@link readObjectLiteral} asks, and tells, of its caller. */
export interface EntryVisitor {
	/**
	 * Whether to read what the value of the entry at `path` opens with
	 * `opener`: the entries of an object literal (`{`), or of each object
	 * literal among an array literal's elements (`[`), under `path`. A value
	 * not read so is one entry, its brackets and all.
	 */
	readonly descend: (path: readonly string[], opener: number) => boolean;
	/** Each entry, once its value ends: an entry inside another's value is told first. */
	readonly entry: (entry: ObjectEntry) => void;
}

/**
 * A bracket the walk stands in. One that opens structure — the object, an
 * object or array value it descends into, an object element of such an array —
 * has a path; any other bracket — a call's, a value's own object — is passed
 * over whole.
 */
interface Frame extends EntryFrame {
	/** The keys down to its entries, or to its elements with `[]` last; null for a bracket that is no structure. */
	readonly path: readonly string[] | null;
	/** Where the value of the entry it is in, or its element, starts — -1 while none has: before a key's `:`, or past what is no entry. */
	start: number;
	/** The entry's key and where it stands, for a `{`. */
	keyStart: number;
	keyEnd: number;
}

/**
 * Each `key: value` entry of the object literal that opens `source[from, to)`,
 * in the file's offsets, read in one walk: told to `visitor.entry` with its
 * path when its value ends, and the entries of what a value opens read too
 * where `visitor.descend` says.
 *
 * A spread, a shorthand property, a method and a computed key are not entries
 * and are skipped; an object that never closes is read to `to`.
 */
export function readObjectLiteral(
	{ source, jsx }: ScriptText,
	from: number,
	to: number,
	visitor: EntryVisitor,
): void {
	const open = skipTrivia(source, from, to);
	if (source.charCodeAt(open) !== CC_BRACE_OPEN) return;
	const frames: Frame[] = [];
	/** Tell the entry `frame` is in, its value ending before `end`, and start the next. */
	const settle = (frame: Frame, end: number): void => {
		const valueStart = frame.start;
		frame.start = frame.brace ? -1 : skipTrivia(source, end + 1, to);
		if (!frame.brace || frame.key === null || valueStart === -1) return;
		const valueEnd = skipWhileBack(source, end - 1, isUnicodeSpaceCode, valueStart - 1) + 1;
		const { key, keyStart, keyEnd } = frame;
		frame.key = null;
		if (valueEnd <= valueStart || frame.path === null) return;
		visitor.entry({ path: [...frame.path, key], key, keyStart, keyEnd, valueStart, valueEnd });
	};
	const cursor = new CodeCursor(source, open, to, { jsx });
	while (cursor.next()) {
		const top = frames.at(-1);
		// Whether the token stands in the innermost bracket itself, not in a template inside it.
		const level =
			top !== undefined && cursor.depth === frames.length + (cursor.kind === "open" ? 1 : 0);
		switch (cursor.kind) {
			case "open": {
				const opener = source.charCodeAt(cursor.start);
				frames.push({
					brace: opener === CC_BRACE_OPEN,
					key: null,
					path: top === undefined ? [] : level ? structure(top, cursor.start, opener) : null,
					start: -1,
					keyStart: -1,
					keyEnd: -1,
				});
				const opened = frames[frames.length - 1];
				if (!opened.brace && opened.path !== null)
					opened.start = skipTrivia(source, cursor.start + 1, to);
				break;
			}
			case "close":
				if (top === undefined) break;
				if (top.path !== null) settle(top, cursor.start);
				frames.pop();
				if (frames.length === 0) return;
				break;
			case "code":
				if (!level || top.path === null) break;
				for (let i = cursor.start; i < cursor.end; i++) {
					if (source.charCodeAt(i) === CC_COMMA) settle(top, i);
				}
				break;
			case "word":
			case "quoted": {
				if (!level || top.path === null || !top.brace || top.start !== -1 || top.key !== null)
					break;
				const key = entryKey(cursor, source, open, to);
				if (key === null) break;
				top.key = key;
				top.keyStart = cursor.kind === "quoted" ? cursor.start + 1 : cursor.start;
				top.keyEnd = cursor.kind === "quoted" ? cursor.end - 1 : cursor.end;
				// The value starts past the `:` that made the word a key.
				top.start = skipTrivia(source, skipTrivia(source, cursor.end, to) + 1, to);
				break;
			}
			default:
			// A comment, a literal's parts, a regular expression, an element: part of a value.
		}
	}
	for (let i = frames.length - 1; i >= 0; i--) if (frames[i].path !== null) settle(frames[i], to);

	/** The path of the bracket opening with `opener` at `at` in `frame`, when it opens structure there; else null. */
	function structure(frame: Frame, at: number, opener: number): readonly string[] | null {
		if (frame.path === null || at !== frame.start) return null;
		if (!frame.brace) return opener === CC_BRACE_OPEN ? frame.path : null;
		if (frame.key === null) return null;
		const path = [...frame.path, frame.key];
		if (opener !== CC_BRACE_OPEN && opener !== CC_BRACKET_OPEN) return null;
		if (!visitor.descend(path, opener)) return null;
		return opener === CC_BRACE_OPEN ? path : [...path, "[]"];
	}
}
