// ---------------------------------------------------------------------------
// Expressions — the class lists a JavaScript expression holds
// ---------------------------------------------------------------------------
// What a JavaScript expression spells out as literals and object keys: a
// `cn()` argument, a `:class` binding, a `className={…}` value. Everything
// found here is handed to the one token scan (token-scan.ts), under the
// context the site that holds the expression marks (attribute-sites.ts,
// helper-collectors.ts). The expression is walked with the file's JSX elements
// (`ScriptText`), so it ends a literal where the file's regions do.

import { CC_BRACE_OPEN, CC_BRACKET_OPEN } from "../chars.js";
import { CodeCursor, type ScriptText } from "../js/cursor.js";
import {
	isObjectKeyAt,
	nextCodeIndex,
	opensEntryAfter,
	opensMemberAccess,
	prevCodeIndex,
	trimmedRange,
} from "../js/scan.js";
import { CLASS_HELPER_NAMES, CLASS_MAP_HELPER_NAMES } from "./helper-names.js";
import { forEachMatch } from "./regex-drive.js";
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
	if (
		before > from &&
		source[before] === "=" &&
		(source[before - 1] === "=" || source[before - 1] === "!")
	) {
		return true;
	}
	const after = nextCodeIndex(source, close + 1, to);
	return (
		after < to && (source[after] === "=" || source[after] === "!") && source[after + 1] === "="
	);
}

/**
 * Is the string literal spanning [open, close], with the code at `before`
 * ahead of it, in an expression `[from, to)`, a key rather than a value — an
 * object's `{ "icon-sm": … }` ({@link isObjectKeyAt}), or PHP's `'p-4' => $on`?
 */
function isKey(source: string, before: number, close: number, from: number, to: number): boolean {
	const after = nextCodeIndex(source, close + 1, to);
	if (after >= to) return false;
	if (source.startsWith("=>", after)) return true;
	return isObjectKeyAt(source, before, close + 1, from, to);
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
interface OpenBracket {
	/** Whether it is a `{`, whose comma-separated words are entries. */
	readonly brace: boolean;
	/**
	 * Whether it stands in a call of a function that is no class helper:
	 * `button({ size: "sm" })`, whose keys name that function's options.
	 */
	readonly options: boolean;
	/** Where it opens, when it is a `[` that reads a property: `styles["card"]`; else -1. */
	readonly member: number;
	/** The key of the entry the walk is in, for a `{`: the last word or string that opened one. */
	key: string | null;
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

/** A word of code, for {@link readKeys}: brackets, literals and comments are the cursor's tokens. */
const CODE_WORD_RE = /[A-Za-z_$@][\w$@-]*/g;

/** What {@link readKeys} carries across the code runs of one expression: the word read last, and where it ends. */
interface LastWord {
	word: string;
	end: number;
}

/**
 * The object keys written as identifiers in the run of code `cursor` stands
 * on, in an expression from `from`, read into `keys`, as a class list each. A key in a function's options is no class of this
 * expression. A shorthand entry, `cn({ hidden })`, names a class as a key does,
 * but only a variable says so, so it is read as a file's text is: it compiles,
 * and certifies nothing.
 */
function readKeys(
	keys: CandidateSink,
	source: string,
	{ start, end, before }: CodeCursor,
	from: number,
	open: OpenBracket | undefined,
	last: LastWord,
): void {
	const options = open?.options ?? false;
	forEachMatch(CODE_WORD_RE, source.slice(start, end), (match) => {
		const token = match[0];
		const at = start + match.index;
		last.word = token;
		last.end = at + token.length;
		// What stands before the word: code of this run, or the code before it.
		const previous = prevCodeIndex(source, at, start);
		if (!opensEntryAfter(source, previous < start ? before : previous, from)) return;
		const next = source[nextCodeIndex(source, last.end)];
		if (next === ":" && open?.brace) open.key = token;
		if (options) return;
		if (next === ":") scanClassList(keys, token, at);
		else if (open?.brace && (next === "," || next === "}")) {
			scanText(keys, token, at);
		}
	});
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
 * Each piece is classified where it stands, as the one JavaScript walk reads it
 * (js-cursor.ts's `CodeCursor`), whose brackets this follows token by token: a key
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
	const last: LastWord = { word: "", end: -1 };
	const cursor = new CodeCursor(source, from, to, { jsx });
	while (cursor.next()) {
		const { start, end, before } = cursor;
		const open = brackets.at(-1);
		switch (cursor.kind) {
			case "code":
				if (keys !== null) readKeys(keys, source, cursor, from, open, last);
				break;
			case "open": {
				const opener = source.charCodeAt(start);
				const options =
					opener === CC_BRACE_OPEN || opener === CC_BRACKET_OPEN || before !== last.end - 1
						? (open?.options ?? false)
						: !KEYED_HELPERS.has(last.word);
				const member =
					values !== null && opener === CC_BRACKET_OPEN && opensMemberAccess(source, start, from)
						? start
						: -1;
				brackets.push({ brace: opener === CC_BRACE_OPEN, options, member, key: null });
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
				if (isKey(source, before, close, from, to)) {
					if (open?.brace) open.key = source.slice(start + 1, close);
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
