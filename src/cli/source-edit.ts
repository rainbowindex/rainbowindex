/**
 * How `init` adds an import to a file an app already has: the stylesheet to a
 * JavaScript entry, the plugin to a Vite config, and the activation marker to a
 * stylesheet. A module's import goes on the line after its last one, or first,
 * its imports read by the scanner's JavaScript walker; a stylesheet's goes
 * first, ahead of every rule, since the marker activates the theme the rest of
 * the file is written against.
 */

import { CSS_WHITESPACE_CLASS, trimCSSWhitespace } from "../css/whitespace.js";
import { stripBOM } from "../io.js";
import { readImports } from "../js/imports.js";

/**
 * Inserts `statement` on the line after the last import statement of a module,
 * or first when it has none. The statements are read as code (js/scan.ts), so
 * one written over several lines is passed whole and one in a comment is not
 * one.
 */
export function insertImportStatement(source: string, statement: string): string {
	const last = readImports(source).at(-1);
	if (last === undefined) {
		const content = stripBOM(source);
		return prepend(content === source ? "" : "\ufeff", content, statement);
	}
	const end = newlineAfter(source, last.end);
	const at = source[end] === "\n" ? end + 1 : end;
	return `${source.slice(0, at)}${statement}\n${source.slice(at)}`;
}

/**
 * Inserts `statement` first in a stylesheet, ahead of every rule and import,
 * after only what nothing may precede, because a stylesheet reads neither
 * anywhere else: a byte-order mark and a `@charset` rule.
 */
export function insertFirst(css: string, statement: string): string {
	const content = stripBOM(css);
	const charset = CHARSET_RE.exec(content)?.[0] ?? "";
	const head = `${content === css ? "" : "\ufeff"}${charset}`;
	return prepend(head, content.slice(charset.length), statement);
}

/**
 * Where the line holding `at` ends: its `\n`, or the end of the text. Only a
 * `\n` ends a line here, so a statement inserted after one never splits a CRLF
 * pair.
 */
function newlineAfter(source: string, at: number): number {
	const newline = source.indexOf("\n", at);
	return newline === -1 ? source.length : newline;
}

/** A `@charset` rule at the top of a stylesheet, which nothing may precede. */
const CHARSET_RE = new RegExp(
	`^${CSS_WHITESPACE_CLASS}*@charset${CSS_WHITESPACE_CLASS}+[^;]+;${CSS_WHITESPACE_CLASS}*`,
	"i",
);

/**
 * `statement` on a line of its own after `head`, what has to stay ahead of it,
 * and before a blank line and `rest`; alone after `head` when `rest` holds
 * nothing else.
 */
function prepend(head: string, rest: string, statement: string): string {
	if (trimCSSWhitespace(rest) === "") return `${head}${statement}\n`;
	return `${head}${statement}\n\n${rest}`;
}
