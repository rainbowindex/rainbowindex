/**
 * The `@import` prelude, read as CSS: a target — a quoted string or a `url()`
 * — and whatever condition follows it.
 *
 * CSS-level readers with no knowledge of Rainbow Index: what an import *means*
 * to the compiler (a marker, a preset, a theme) is a question for the layers
 * above, which read targets through these, so every reader reads a target one
 * way.
 */

import { asciiLowercase, isCSSWhitespace, isQuoteCode, skipWhile } from "../chars.js";
import { spliceSpans, type TextSpan } from "../text.js";
import { trimCSSWhitespace } from "./whitespace.js";
import { escapeEnd, unescapeIdent, unescapeString } from "./escape.js";
import { atRules, isCSSAtRuleNamed, statementAtRule } from "./at-rules.js";
import { firstCode } from "./comments.js";
import { preludeEnd, readString, STYLESHEET } from "./lexer.js";
import { isCallTo } from "./calls.js";
import { nameEnd } from "./names.js";
import { blankBlocks } from "./top-level.js";

/** The text read out of one target position, and where the reader stopped. */
export interface ImportTargetRead {
	readonly target: string | null;
	readonly nextIndex: number;
}

/**
 * Read a quoted string starting at `start`: its contents with escapes
 * resolved, and the index just past the closing quote. Null when no quote
 * opens there, or when the string never closes — which, as the lexer reads
 * it, is at a line break or the end of the text. Escapes are read as CSS
 * reads a string's ({@link unescapeString}): `"a\"b"` is `a"b`.
 */
function readQuotedImportTarget(src: string, start: number): ImportTargetRead {
	if (!isQuoteCode(src.charCodeAt(start))) return { target: null, nextIndex: start };
	const { end, closed } = readString(src, start);
	if (!closed) return { target: null, nextIndex: end };
	return { target: unescapeString(src.slice(start + 1, end - 1)), nextIndex: end };
}

/** Where a `url(`'s argument starts, read from its name. */
const URL_OPEN = "url(".length;

/**
 * Read a `url(…)` starting at `start`: the target inside it, quoted or bare,
 * and the index just past its `)`. Null, with `nextIndex` at `start`, when no
 * `url(` opens there. An `@import` target and a `@font` face's `src` both come
 * through here.
 *
 * The name is a call's ({@link isCallTo}), so `url ("a.css")` opens none. The
 * argument is not read as a call's, because CSS reads an unquoted `url(` as a
 * token of its own, where `/*` and a quote are ordinary characters and only an
 * escape keeps a `)` from ending it. The text ending closes it, as it closes
 * every open token in CSS, so `url(foo` names `foo`.
 */
export function readURL(src: string, start: number): ImportTargetRead {
	if (!isCallTo(src, "url", start)) return { target: null, nextIndex: start };
	const first = skipWhile(src, start + URL_OPEN, isCSSWhitespace);
	const pastParen = (at: number): number => (src[at] === ")" ? at + 1 : at);
	if (isQuoteCode(src.charCodeAt(first))) {
		const quoted = readQuotedImportTarget(src, first);
		return {
			target: quoted.target,
			nextIndex: pastParen(skipWhile(src, quoted.nextIndex, isCSSWhitespace)),
		};
	}
	let i = first;
	while (i < src.length && src[i] !== ")") i = src[i] === "\\" ? escapeEnd(src, i) : i + 1;
	const end = Math.min(i, src.length);
	const target = unescapeIdent(trimCSSWhitespace(src.slice(first, end)));
	return { target: target || null, nextIndex: pastParen(end) };
}

/**
 * Read an `@import` prelude's target, starting just past the at-rule name.
 *
 * `nextIndex` lands just past the target token, so a caller can tell a bare
 * `@import "a.css";` from a conditional `@import "a.css" screen;` by looking
 * at what follows — which is how the import inliner decides what it may
 * safely replace.
 */
export function readImportTarget(src: string, paramsStart: number): ImportTargetRead {
	const i = skipWhile(src, paramsStart, isCSSWhitespace);
	if (i >= src.length) return { target: null, nextIndex: i };
	if (isQuoteCode(src.charCodeAt(i))) {
		return readQuotedImportTarget(src, i);
	}
	return readURL(src, i);
}

/**
 * An `@import` prelude — what follows the at-rule's name, up to its `;` — split
 * into the target it names and the condition after it: a media query,
 * `layer()`, `supports()`, empty for an unconditional import. Null when there
 * is no target to read.
 */
export function readImportPrelude(prelude: string): { target: string; condition: string } | null {
	const { target, nextIndex } = readImportTarget(prelude, 0);
	if (target === null) return null;
	return { target, condition: trimCSSWhitespace(prelude.slice(nextIndex)) };
}

/**
 * Whether `css` can hold an `@import`, in any case, as CSS reads an at-rule's
 * name: the cheap test ahead of reading the imports. A comment or a string may
 * answer yes; a text that answers no holds none.
 */
export function mayHoldImport(css: string): boolean {
	return /@import/i.test(css);
}

/** Every `@import` target in `src`, in source order, outside comments and strings. */
export function readImportTargets(src: string): string[] {
	const targets: string[] = [];
	atRules(
		src,
		(found, _start, afterName) => {
			if (!isCSSAtRuleNamed(found, "import")) return undefined;
			const { target, nextIndex } = readImportTarget(src, afterName);
			if (target !== null) targets.push(target);
			return nextIndex;
		},
		STYLESHEET,
	);
	return targets;
}

/** The at-rules CSS reads only at the top of a stylesheet, ahead of every rule. */
const LEADING_STATEMENTS: ReadonlySet<string> = new Set([
	"charset",
	"import",
	"layer",
	"namespace",
]);

/**
 * Whether an at-rule belongs to a stylesheet's lead — what has to stay above
 * the rules a tool writes at the top of the file: a `@charset`, `@import`,
 * `@layer` or `@namespace` written as a statement. CSS reads `@charset` only
 * first, `@import` and `@namespace` only ahead of every rule, and a `@layer`
 * statement sets the layer order where it stands.
 *
 * One written with a block ends the lead, whatever its name: a `@layer` block
 * is a rule, and the other three take no block, so one written with one is not
 * a statement the lead keeps.
 */
export function isLeadingStatement(name: string, hasBlock: boolean): boolean {
	return !hasBlock && LEADING_STATEMENTS.has(name);
}

/**
 * How many of a stylesheet's leading statements, named in order and in lower
 * case, an `@import` added to it goes after: as late as CSS still reads one. A
 * `@namespace` ends the imports, and so does a `@layer` statement that follows
 * one; a `@charset`, and a `@layer` ahead of the first, do not.
 */
export function importsEnd(names: readonly string[]): number {
	let imported = false;
	const end = names.findIndex((name) => {
		if (name === "namespace" || (name === "layer" && imported)) return true;
		imported ||= name === "import";
		return false;
	});
	return end === -1 ? names.length : end;
}

/** A stylesheet taken apart where a tool writes rules of its own into it ({@link readLead}). */
export interface StylesheetLead {
	/** Its lead as far as CSS reads an `@import` ({@link importsEnd}), comments included, then every other `@import` it holds. */
	readonly imports: string;
	/** The rest of its lead: a `@namespace`, and what follows one. */
	readonly statements: string;
	/** Everything the lead stands above. */
	readonly rest: string;
}

/**
 * The statement whose at-rule name ends at `afterName`, with the `;` that ends it
 * — added where the text ends first — and where it ends; null for a block, and
 * for one that a `;` does not end, inside a `url(` or a comment that never
 * closes: moved above other text, that one would take the text in with it.
 */
function movableStatement(
	css: string,
	start: number,
	afterName: number,
): { readonly text: string; readonly end: number } | null {
	const statement = statementAtRule(css, afterName);
	if (statement === null) return null;
	const text = `${css.slice(start, statement.preludeEnd)};`;
	if (preludeEnd(text, afterName - start, STYLESHEET) !== text.length - 1) return null;
	return { text, end: statement.end };
}

/**
 * `css` taken apart at its lead ({@link isLeadingStatement}), so rules written
 * between the lead and the rest leave every `@import` where CSS reads it.
 *
 * An `@import` below the lead is moved up into it. Inlining the imports around
 * one is what puts it there: `@import "./a.css"; @import url(…);` is a file's
 * rules and then an import, which a browser drops. postcss-import, and Vite over
 * a whole bundle, move one up the same way.
 */
export function readLead(css: string): StylesheetLead {
	const names: string[] = [];
	const texts: string[] = [];
	let at = 0;
	for (;;) {
		const code = firstCode(css.slice(at));
		if (code === -1 || css[at + code] !== "@") break;
		const start = at + code;
		const afterName = nameEnd(css, start + 1);
		if (afterName === -1) break;
		const name = asciiLowercase(css.slice(start + 1, afterName));
		if (!isLeadingStatement(name, false)) break;
		const statement = movableStatement(css, start, afterName);
		if (statement === null) break;
		names.push(name);
		// The comments above a statement go where it goes.
		texts.push(css.slice(at, start) + statement.text);
		at = statement.end;
	}

	const below = css.slice(at);
	const moved: string[] = [];
	const cuts: TextSpan[] = [];
	if (mayHoldImport(below)) {
		atRules(
			blankBlocks(below, STYLESHEET),
			(name, start, afterName) => {
				if (!isCSSAtRuleNamed(name, "import")) return undefined;
				const statement = movableStatement(below, start, afterName);
				if (statement === null) return undefined;
				moved.push(statement.text);
				// With its line break, so a statement on its own line leaves no blank one.
				const end = statement.end + (below[statement.end] === "\n" ? 1 : 0);
				cuts.push({ start, end, text: "" });
				return statement.end;
			},
			STYLESHEET,
		);
	}

	const split = importsEnd(names);
	return {
		imports: [trimCSSWhitespace(texts.slice(0, split).join("")), ...moved]
			.filter((text) => text !== "")
			.join("\n"),
		statements: trimCSSWhitespace(texts.slice(split).join("")),
		rest: names.length + cuts.length === 0 ? css : trimCSSWhitespace(spliceSpans(below, cuts)),
	};
}
