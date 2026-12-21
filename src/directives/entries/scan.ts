/**
 * The entry grammar a scanned directive body is read with: `key: value`
 * entries, or `name { … }` blocks. {@link scanEntries} cuts the text into seven
 * shapes ({@link EntryKind}), and the groups readers ask about are named here
 * once ({@link isKeyed}); what a reader makes of the five that are not what it
 * takes is policy.ts's, and a nested `name { … }` block's slots are block.ts's.
 *
 * Every entry is the unit of reporting: what is said of one goes through a
 * report scoped to it (`atEntry`), and which codes then span the entry is
 * report.ts's `ENTRY_PRECISE`, not the call site's.
 */

import {
	asciiLowercase,
	CC_BRACE_OPEN,
	CC_COLON,
	CC_COMMA,
	CC_NEWLINE,
	CC_SEMICOLON,
	CC_SLASH,
	isCSSWhitespace,
	skipWhile,
	skipWhileBack,
} from "../../chars.js";
import { trimCSSWhitespace } from "../../css/whitespace.js";
import type { Place } from "../../css/comments.js";
import { unescapeIdent } from "../../css/escape.js";
import {
	closingBrace,
	DIRECTIVE_TEXT,
	stopsAt,
	VALUE_TEXT,
	type WalkHooks,
	walk,
} from "../../css/lexer.js";
import type { Span } from "../../diagnostics.js";

/**
 * The canonical removal spelling: `name: initial`, in any case, as CSS reads a
 * keyword.
 *
 * `initial` is the CSS-wide keyword for "unset this", and it is the only
 * candidate that survives every parser in the compatibility matrix while still
 * reading correctly to someone who has never seen a directive. `none` parses
 * too and is unavailable: it is a legitimate *value* in several scales, where
 * `@shadow { card: none; }` means a shadow of `none` rather than the removal
 * of `card`. A custom property set to `initial` is guaranteed-invalid at
 * computed-value time, so no working token reads as one. See
 * `__tests__/directives/syntax-compat.test.ts`.
 */
function isRemovalValue(value: string): boolean {
	return asciiLowercase(value) === "initial";
}

/**
 * How a body's entries end. Whether a depth-0 newline ends an entry: a scale's
 * body splits entries at newlines — except after a trailing comma, the
 * standard CSS wrap for multi-line values, after the colon, where a formatter
 * puts the first value of a multi-line declaration, and after a slash, where it
 * wraps a value too wide for its line — while `@animate` and `@font` values, and
 * every nested block, run across newlines to their `{` or `;`. Required, not
 * defaulted: each directive states its own in the registry.
 */
export interface EntryGrammar {
	readonly newlineTerminates: boolean;
}

/**
 * How a flat body's entries end: at a `;`, or at a line break that does not
 * follow a comma, a colon or a slash. Every scale reads its body this way, and
 * so does every body of options.
 */
export const FLAT_ENTRIES: EntryGrammar = { newlineTerminates: true };

/**
 * How a nested rule's declarations end — a colour entry's block, a font slot's
 * — which is where CSS ends one: at its `;`, and never at a line break.
 */
export const NESTED_ENTRIES: EntryGrammar = { newlineTerminates: false };

/** An entry's position, in the scanned text and in the stylesheet. */
export interface EntrySpan {
	/** Where it starts in the scanned source. */
	readonly start: number;
	/** Just past it and its terminator in the scanned source. */
	readonly end: number;
	/**
	 * `[start, end)` of its text in the stylesheet, as the author wrote it: what a
	 * diagnostic about the entry spans, and what a `ri-disable-next-line` above it
	 * matches.
	 */
	readonly at: Span;
}

/** `key: value`. */
export interface DeclarationEntry extends EntrySpan {
	readonly kind: "declaration";
	/** The key, its CSS escapes decoded. */
	readonly key: string;
	/** The value, trimmed. */
	readonly value: string;
}

/** `key: value { … }`, a block after a declaration, which no body takes. */
export interface BlockedEntry extends EntrySpan {
	readonly kind: "blocked";
	readonly key: string;
	readonly value: string;
	/** The block's content, trimmed. */
	readonly block: string;
}

/** `name { … }`: a nested entry to `@color`, `@animate` and `@font`, a utility block to a scale. */
export interface BlockEntry extends EntrySpan {
	readonly kind: "block";
	/** The name, its CSS escapes decoded as a key's are. */
	readonly name: string;
	/** The name as written, trimmed, for a reader that tells spellings apart. */
	readonly written: string;
	/** The block's content, trimmed. */
	readonly block: string;
	/** Where an offset of {@link block} stands in the stylesheet, for a reader that scans it. */
	readonly place: Place;
}

/** Text that states no key: no colon and no block after it, or nothing before its colon or its block. */
export interface StrayEntry extends EntrySpan {
	readonly kind: "stray";
	readonly text: string;
}

/** `key: initial`, which takes a token out of what an earlier block defined. */
export interface RemovalEntry extends EntrySpan {
	readonly kind: "removal";
	readonly key: string;
}

/** A declaration whose `{` block never closes, which ends the scan: `key: value {`. */
export interface UnclosedEntry extends EntrySpan {
	readonly kind: "unclosed";
	readonly key: string;
	readonly value: string;
}

/** Colon-less text whose `{` block never closes, which ends the scan: `name {`. */
export interface UnclosedTextEntry extends EntrySpan {
	readonly kind: "unclosed-text";
	readonly text: string;
}

/** One entry produced by {@link scanEntries}. */
export type ScannedEntry =
	| DeclarationEntry
	| BlockedEntry
	| BlockEntry
	| StrayEntry
	| RemovalEntry
	| UnclosedEntry
	| UnclosedTextEntry;

/** The seven shapes {@link scanEntries} cuts a body into, by name. */
export type EntryKind = ScannedEntry["kind"];

/** The entry of kind `K`: `EntryOfKind<"blocked">` is a {@link BlockedEntry}. */
export type EntryOfKind<K extends EntryKind> = Extract<ScannedEntry, { readonly kind: K }>;

/**
 * Which kinds state a key and a value with a colon between them, the grouping
 * every reader of a key asks for (normalizing it, reading a slot by it, naming
 * an entry by it). A table over every kind, not a list of the ones that do, so
 * a kind added to {@link ScannedEntry} does not compile until it is placed.
 * A removal states a key and no value, so it is not keyed: the one reader that
 * names it by its key ({@link nameOf}) says so itself.
 */
const KEYED = {
	declaration: true,
	blocked: true,
	unclosed: true,
	removal: false,
	block: false,
	stray: false,
	"unclosed-text": false,
} as const satisfies { readonly [K in EntryKind]: boolean };

/** The kinds {@link KEYED} marks. */
type KeyedKind = { [K in EntryKind]: (typeof KEYED)[K] extends true ? K : never }[EntryKind];

/** An entry that states `key: value`, whatever follows it: a declaration, a blocked or an unclosed one. */
export type KeyedEntry = EntryOfKind<KeyedKind>;

/** Whether `entry` states `key: value` ({@link KeyedEntry}). */
export function isKeyed(entry: ScannedEntry): entry is KeyedEntry {
	return KEYED[entry.kind];
}

/**
 * The name an entry states: a block's name, or the key before its colon, once a
 * CSS escape is decoded, so `\32 xl { … }` and `2xl: …` name one thing. Null for
 * text that states none.
 */
export function nameOf(entry: DeclarationEntry | BlockEntry): string;
export function nameOf(entry: ScannedEntry): string | null;
export function nameOf(entry: ScannedEntry): string | null {
	if (entry.kind === "block") return entry.name;
	if (isKeyed(entry) || entry.kind === "removal") return entry.key;
	return null;
}

/**
 * An entry of a directive's body as its row reads it: the resolver has taken
 * the removals out (`readDirectiveBody`), so a body reader never meets one.
 */
export type BodyEntry = Exclude<ScannedEntry, RemovalEntry>;

/**
 * The characters an entry's walk stops at: its brackets, its colon and its
 * terminators. A body's text is comment-stripped before it is scanned, so an
 * entry is read as a value is: with no comments left, and `//` in it text.
 */
const ENTRY_STOPS: WalkHooks = { stops: stopsAt(":;{\n") };

/** What stands between two entries of a body, and is skipped: CSS whitespace and stray semicolons. */
function isBetweenEntries(code: number): boolean {
	return isCSSWhitespace(code) || code === CC_SEMICOLON;
}

/**
 * Where the entry after a `ri-disable-next-line` comment starts: the first
 * character at or after `from` that is none of what {@link scanEntries} skips
 * between entries, a comment included, since a body's reader never sees one.
 * Read by the walk a directive's text is read by, so `css` is the stylesheet.
 */
export function nextEntryStart(css: string, from: number): number {
	let start = -1;
	const open = (at: number): void => {
		if (start === -1) start = at;
	};
	walk(
		css,
		from,
		(code, at) => {
			if (isBetweenEntries(code)) return false;
			open(at);
			return true;
		},
		DIRECTIVE_TEXT,
		{ string: open },
	);
	return start;
}

/**
 * Scan a directive body's top-level entries. Expects comment-stripped input.
 *
 * The scan is the lexer's, so strings, escapes, parentheses and brackets are
 * read as CSS reads them, and `;`, `{` or a newline end an entry only at depth
 * 0 outside a string. Blocks are captured whole, so a `name: initial` inside
 * one is that block's to read.
 *
 * `place` says where an offset of `src` stands in the stylesheet, for each
 * entry's {@link EntrySpan.at}. Left out, the stylesheet is `src`.
 *
 * A generator, so a reader that iterates a nested block's entries while it
 * reports hears its own warnings in source order.
 */
export function* scanEntries(
	src: string,
	grammar: EntryGrammar,
	place: Place = (offset) => offset,
): Generator<ScannedEntry, void, undefined> {
	// One entry's state, reset at its start: the first top-level colon.
	let entryStart = 0;
	let colon = -1;
	// Stops at the first terminator outside parentheses and brackets: `;`, `{`,
	// or a line break that ends the entry — not one after a comma, the standard
	// CSS wrap for a list, nor one after the colon, where a formatter puts a
	// declaration's value, nor one after a slash, where it wraps a light/dark
	// pair. A brace inside them is text; one outside them is where the walk
	// stops, so the braces' own depth is never read.
	const visit = (code: number, at: number, parens: number, brackets: number): boolean => {
		if (parens + brackets > 0) return false;
		if (code === CC_COLON) {
			if (colon === -1) colon = at;
		} else if (code !== CC_NEWLINE) {
			return true;
		} else if (grammar.newlineTerminates) {
			// What the line ends in, back to the entry's start: a comma, the colon or
			// a slash carries the entry on.
			const last = skipWhileBack(src, at - 1, isCSSWhitespace, entryStart - 1);
			const before = last < entryStart ? -1 : src.charCodeAt(last);
			return before !== CC_COMMA && before !== CC_COLON && before !== CC_SLASH;
		}
		return false;
	};
	let i = 0;
	while (i < src.length) {
		i = skipWhile(src, i, isBetweenEntries);
		if (i >= src.length) return;

		entryStart = i;
		colon = -1;
		const stop = walk(src, i, visit, VALUE_TEXT, ENTRY_STOPS);
		const end = stop === -1 ? src.length : stop;

		// Keys and block names are unescaped where they are produced, because
		// `@rounded` and `@font` validate the key again themselves, and a decode
		// applied at only one of the readers leaves the others seeing a backslash
		// and rejecting a key the theme does define.
		const key =
			colon === -1 ? null : unescapeIdent(trimCSSWhitespace(src.slice(entryStart, colon)));
		const value = trimCSSWhitespace(src.slice(colon === -1 ? entryStart : colon + 1, end));

		// The entry's trailing block. An unterminated one ends the scan with the
		// entry that opened it.
		const opensBlock = stop !== -1 && src.charCodeAt(stop) === CC_BRACE_OPEN;
		const close = opensBlock ? closingBrace(src, stop, VALUE_TEXT) : -1;
		i = opensBlock && close !== -1 ? close + 1 : stop === -1 || opensBlock ? src.length : stop + 1;
		const span: EntrySpan = {
			start: entryStart,
			end: i,
			at: [place(entryStart), place(skipWhileBack(src, i - 1, isCSSWhitespace, entryStart) + 1)],
		};

		if (opensBlock && close === -1) {
			if (key !== null) yield { kind: "unclosed", key, value, ...span };
			else if (value) yield { kind: "unclosed-text", text: value, ...span };
			return;
		}
		const block = opensBlock ? trimCSSWhitespace(src.slice(stop + 1, close)) : null;
		if (key === "" || (key === null && value === "")) {
			// Nothing before the colon, or before the block: `: 5px;`, `{ … }`.
			yield {
				kind: "stray",
				text: trimCSSWhitespace(src.slice(entryStart, end)) || "{ … }",
				...span,
			};
		} else if (key === null) {
			if (block === null) {
				yield { kind: "stray", text: value, ...span };
			} else {
				const blockStart = skipWhile(src, stop + 1, isCSSWhitespace);
				yield {
					kind: "block",
					name: unescapeIdent(value),
					written: value,
					block,
					place: (offset) => place(blockStart + offset),
					...span,
				};
			}
		} else if (block !== null) {
			yield { kind: "blocked", key, value, block, ...span };
		} else if (isRemovalValue(value)) {
			yield { kind: "removal", key, ...span };
		} else {
			yield { kind: "declaration", key, value, ...span };
		}
	}
}
