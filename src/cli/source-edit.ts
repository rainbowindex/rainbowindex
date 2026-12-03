/**
 * How `init` adds an import to a file an app already has: the stylesheet to a
 * JavaScript entry, the plugin to a Vite config, and the activation marker to a
 * stylesheet. A module's import goes on the line after its last one, or first,
 * its imports read by the scanner's JavaScript walker; a stylesheet's goes
 * first, ahead of every rule, since the marker activates the theme the rest of
 * the file is written against.
 */

import { CSS_WHITESPACE_CLASS, trimCSSWhitespace } from "../chars.js";
import { stripBOM } from "../io.js";
import { readImports } from "../js/imports.js";

/**
 * Inserts `statement` on the line after the last import statement of a module,
 * or at the top when it has none. The statements are read as code
 * (js/scan.ts), so one written over several lines is passed whole and
 * one in a comment is not one.
 */
export function insertImportStatement(source: string, statement: string): string {
	const last = readImports(source).at(-1);
	return insertAtLine(source, last === undefined ? 0 : lineEnd(source, last.end), statement);
}

/**
 * Inserts `statement` first in a stylesheet, ahead of every rule and import,
 * after only what nothing may precede (a byte-order mark, `@charset`).
 */
export function insertFirst(css: string, statement: string): string {
	return insertAtLine(css, 0, statement);
}

/** Where the line holding `at` ends: its newline, or the end of the text. */
function lineEnd(source: string, at: number): number {
	const newline = source.indexOf("\n", at);
	return newline === -1 ? source.length : newline;
}

/** A `@charset` rule at the top of a stylesheet, which nothing may precede. */
const CHARSET_RE = new RegExp(
	`^${CSS_WHITESPACE_CLASS}*@charset${CSS_WHITESPACE_CLASS}+[^;]+;${CSS_WHITESPACE_CLASS}*`,
	"i",
);

/**
 * `statement` on a line of its own after the line ending at `insertAt`, or
 * first, before a blank line, at 0 — where "first" keeps a byte-order mark and a
 * `@charset` rule ahead of it, because a stylesheet reads neither anywhere else.
 * A file that holds nothing else gets the statement alone.
 */
function insertAtLine(source: string, insertAt: number, statement: string): string {
	if (insertAt !== 0) {
		const at = source[insertAt] === "\n" ? insertAt + 1 : insertAt;
		return `${source.slice(0, at)}${statement}\n${source.slice(at)}`;
	}
	const content = stripBOM(source);
	const bom = content === source ? "" : "\ufeff";
	const charset = CHARSET_RE.exec(content)?.[0] ?? "";
	const rest = content.slice(charset.length);
	if (trimCSSWhitespace(rest) === "") return `${bom}${charset}${statement}\n`;
	return `${bom}${charset}${statement}\n\n${rest}`;
}
