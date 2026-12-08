// ---------------------------------------------------------------------------
// Expressions — the class lists a JavaScript expression holds
// ---------------------------------------------------------------------------
// What a JavaScript expression spells out as literals and object keys: a
// `cn()` argument, a `:class` binding, a `className={…}` value, each handed to
// the token scan (token-scan.ts) under the context the site that holds the
// expression marks. The expression is walked with the file's JSX elements
// (`ScriptText`), so it ends a literal where the file's regions do.
//
// The walk's structure — the brackets it stands in, the key of the entry it is
// in, the call a bracket opens — is tracked whatever the caller collects; what
// the caller asked for ({@link ExpressionSinks}) decides only what is written.

import {
	CC_BANG,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_BRACKET_OPEN,
	CC_COMMA,
	CC_EQUALS,
	CC_PAREN_OPEN,
} from "../chars.js";
import { isClassKeyName } from "../js/chars.js";
import { CodeCursor, type ScriptText } from "../js/cursor.js";
import { type EntryFrame, entryKey } from "../js/object-literal.js";
import { opensEntryAfter, skipTrivia, trimmedRange } from "../js/scan.js";
import { CLASS_HELPER_NAMES, CLASS_MAP_HELPER_NAMES } from "./helper-names.js";
import type { CandidateSink } from "./sinks.js";
import { scanClassList, scanText } from "./token-scan.js";

/** Reads the value `text.source[from, to)` into `sink`. */
export type ValueVisitor = (
	sink: CandidateSink,
	text: ScriptText,
	from: number,
	to: number,
) => void;

/** Tokenize `source[from, to)` as a class list, when anything is left of it trimmed. */
function scanTrimmed(sink: CandidateSink, source: string, from: number, to: number): void {
	const trimmed = trimmedRange(source, from, to);
	if (trimmed) scanClassList(sink, source.slice(trimmed[0], trimmed[1]), trimmed[0]);
}

/**
 * Is the string literal spanning [open, close], with the code at `before`
 * ahead of it, an operand of `==`/`!=` (and so `===`/`!==`)? Only equality is
 * matched: a bare `=` is assignment, where `const base = "px-2"` is a perfectly
 * ordinary class list.
 */
function isEqualityOperand(
	source: string,
	before: number,
	close: number,
	from: number,
	to: number,
): boolean {
	if (before > from && source.charCodeAt(before) === CC_EQUALS) {
		const operator = source.charCodeAt(before - 1);
		if (operator === CC_EQUALS || operator === CC_BANG) return true;
	}
	const after = skipTrivia(source, close + 1, to);
	if (after >= to) return false;
	const operator = source.charCodeAt(after);
	return (
		(operator === CC_EQUALS || operator === CC_BANG) && source.charCodeAt(after + 1) === CC_EQUALS
	);
}

/**
 * The key the string literal `cursor` stands on is, in an expression
 * `[from, to)`, without its quotes — an object's `{ "icon-sm": … }`
 * ({@link entryKey}), or PHP's `'p-4' => $on` — or null when it is a value.
 */
function stringKey(cursor: CodeCursor, source: string, from: number, to: number): string | null {
	const key = entryKey(cursor, source, from, to);
	if (key !== null) return key;
	const { start, end } = cursor;
	const after = skipTrivia(source, end, to);
	return after < to && source.startsWith("=>", after) ? source.slice(start + 1, end - 1) : null;
}

/** The helpers whose object arguments' keys are classes, which their own readers read. */
const KEYED_HELPERS: ReadonlySet<string> = new Set([
	...CLASS_HELPER_NAMES,
	...CLASS_MAP_HELPER_NAMES,
]);

/**
 * The keys whose value is a class list in a function's options: what `recipe()`,
 * `cva` and `tv` read as the classes added to a call (merge/recipe.ts).
 */
const OPTION_CLASS_KEYS: ReadonlySet<string> = new Set(["class", "className"]);

/** A bracket of an expression, open at the point a walk has reached. */
interface OpenBracket extends EntryFrame {
	/**
	 * Whether it stands in a call of a function that is no class helper:
	 * `button({ size: "sm" })`, whose keys name that function's options.
	 */
	readonly options: boolean;
	/** Where it opens, when it is a `[` that reads a property: `styles["card"]`; else -1. */
	readonly member: number;
}

/**
 * Whether a value stands in a function's options under a key that names no
 * class list: `quiet` in `button({ tone: "quiet" })` names a variant, while
 * `button({ class: "p-2" })` adds classes. Still collected, since dropping it
 * would change the generated CSS, and marked, so an editor or a lint rule does
 * not report `quiet` as a bad class.
 */
function isOptionValue(open: OpenBracket | undefined): boolean {
	return (
		open?.brace === true && open.options && (open.key === null || !OPTION_CLASS_KEYS.has(open.key))
	);
}

/**
 * The word `cursor` stands on, in an expression `[from, to)`, as a key: an
 * object key written as an identifier — `key`, which {@link entryKey} found —
 * read into `keys` as a class list. A shorthand entry, `cn({ hidden })`, names
 * a class as a key does, but only a variable says so, so it is read as a
 * file's text is: it compiles, and certifies nothing. A number is no class
 * ({@link isClassKeyName}).
 */
function readWordKey(
	keys: CandidateSink,
	source: string,
	{ start, end, before }: CodeCursor,
	from: number,
	to: number,
	open: OpenBracket | undefined,
	key: string | null,
): void {
	if (key !== null) {
		if (isClassKeyName(key)) scanClassList(keys, key, start);
		return;
	}
	if (!open?.brace || !opensEntryAfter(source, before, from)) return;
	const after = skipTrivia(source, end, to);
	const next = after < to ? source.charCodeAt(after) : -1;
	const word = source.slice(start, end);
	if ((next === CC_COMMA || next === CC_BRACE_CLOSE) && isClassKeyName(word)) {
		scanText(keys, word, start);
	}
}

/**
 * Where the text of an expression goes: its values — string literals, and a
 * template literal's text — and its keys, an object key written as an
 * identifier or as a string. `null` collects nothing.
 */
export interface ExpressionSinks {
	readonly values: CandidateSink | null;
	readonly keys: CandidateSink | null;
}

/**
 * Read `source[from, to)` as JavaScript, once, and hand every literal and object
 * key to the sink its place in the expression gives it.
 *
 * Each piece is classified where it stands, as the JavaScript lexer reads it
 * (js/cursor.ts' `CodeCursor`), whose brackets this follows token by token: a key
 * or a value, and a value that is an equality operand — `mode === "default"` —
 * or in a computed member key — `styles["card"]` — is still collected, since
 * dropping it would change the generated CSS, and flagged, so an editor does not
 * report `default` or `card` as a bad class. A member key is flagged the whole
 * of its brackets, when the walk closes them: marking is not collecting, so no
 * class is lost, and only the origin narrows. A comment is no text at all. The
 * values a template interpolates are values like any other: `cn(\`p-2 ${on ?
 * "flex" : "grid"}\`)` gives `flex` and `grid` alike.
 */
export function collectExpression(
	{ source, jsx }: ScriptText,
	from: number,
	to: number,
	{ values, keys }: ExpressionSinks,
): void {
	const brackets: OpenBracket[] = [];
	const cursor = new CodeCursor(source, from, to, { jsx });
	while (cursor.next()) {
		const { start, end, before } = cursor;
		const open = brackets.at(-1);
		switch (cursor.kind) {
			case "word": {
				const key = entryKey(cursor, source, from, to);
				if (key !== null && open?.brace) open.key = key;
				if (keys !== null && !open?.options) readWordKey(keys, source, cursor, from, to, open, key);
				break;
			}
			case "open": {
				const opener = source.charCodeAt(start);
				// A `(` right after a word calls it.
				const callee =
					opener === CC_PAREN_OPEN && cursor.beforeWord !== -1
						? source.slice(cursor.beforeWord, before + 1)
						: null;
				brackets.push({
					brace: opener === CC_BRACE_OPEN,
					options: callee === null ? (open?.options ?? false) : !KEYED_HELPERS.has(callee),
					member: opener === CC_BRACKET_OPEN && cursor.readsProperty ? start : -1,
					key: null,
				});
				break;
			}
			case "close": {
				const closed = brackets.pop();
				if (values !== null && closed !== undefined && closed.member !== -1) {
					values.mark(closed.member, end, "expression");
				}
				break;
			}
			case "quoted": {
				const close = end - 1;
				const key = stringKey(cursor, source, from, to);
				if (key !== null) {
					if (open?.brace) open.key = key;
					if (keys !== null && !open?.options) scanTrimmed(keys, source, start + 1, close);
					break;
				}
				if (values === null) break;
				if (isEqualityOperand(source, before, close, from, to) || isOptionValue(open)) {
					values.mark(start, end, "expression");
				}
				scanTrimmed(values, source, start + 1, close);
				break;
			}
			case "template-text":
				// Unterminated tails are deliberately ignored: the whole-file scan reads
				// their tokens as plain candidates, and truncated input certifies nothing.
				if (values !== null && cursor.terminated) scanTrimmed(values, source, start, end);
				break;
			default:
			// A comment, a regular expression, a template's delimiters: no text.
		}
	}
}

/** An expression whose keys and values are both classes: a `cn()` argument, a `:class` binding. */
export function collectClassishExpression(
	sink: CandidateSink,
	text: ScriptText,
	from: number,
	to: number,
): void {
	collectExpression(text, from, to, { values: sink, keys: sink });
}
