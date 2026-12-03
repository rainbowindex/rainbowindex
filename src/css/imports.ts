/**
 * The `@import` prelude, read as CSS: a target — a quoted string or a `url()`
 * — and whatever condition follows it.
 *
 * CSS-level readers with no knowledge of Rainbow Index: what an import *means*
 * to the compiler (a marker, a preset, a theme) is the activation layer's
 * question (directives/activation.ts), which reads targets through these and
 * decides on its own. Kept beside the lexer so the text inliner, the PostCSS
 * plugin, the migrator, the commands that edit a stylesheet and the `@font`
 * grammar all read a target one way.
 */

import { isCSSWhitespace, skipWhile, trimCSSWhitespace } from "../chars.js";
import { unescapeIdent, unescapeString } from "./escape.js";
import { atRules, isCSSAtRuleNamed } from "./at-rules.js";
import { readString, STYLESHEET } from "./lexer.js";
import { isCallTo } from "./calls.js";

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
	const quote = src[start];
	if (quote !== '"' && quote !== "'") return { target: null, nextIndex: start };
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
	if (src[first] === '"' || src[first] === "'") {
		const quoted = readQuotedImportTarget(src, first);
		return {
			target: quoted.target,
			nextIndex: pastParen(skipWhile(src, quoted.nextIndex, isCSSWhitespace)),
		};
	}
	let i = first;
	while (i < src.length && src[i] !== ")") i += src[i] === "\\" ? 2 : 1;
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
	if (src[i] === '"' || src[i] === "'") {
		return readQuotedImportTarget(src, i);
	}
	return readURL(src, i);
}

/**
 * An `@import` prelude — what follows the at-rule's name, up to its `;` — split
 * into the target it names and the condition after it: a media query,
 * `layer()`, `supports()`, empty for an unconditional import. Null when there
 * is no target to read.
 *
 * The text inliner (project/imports.ts), the PostCSS plugin's tree inliner, the
 * migrator and the commands that edit a stylesheet ask this.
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
 * a statement the lead keeps. The one rule for the PostCSS plugin's splice
 * (integrations/postcss/tree.ts) and the migrator's (migrate/statements.ts).
 */
export function isLeadingStatement(name: string, hasBlock: boolean): boolean {
	return !hasBlock && LEADING_STATEMENTS.has(name);
}
