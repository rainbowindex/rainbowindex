// ---------------------------------------------------------------------------
// Import statements — the static imports of a module
// ---------------------------------------------------------------------------
// A module's static `import` statements, read as code on the JavaScript lexer
// (cursor.ts' `CodeCursor`): an `import` keyword is one of its words, so an
// `import` in a comment, a string or a property name (`meta.import`) is none.

import {
	CC_BRACE_OPEN,
	CC_COMMA,
	CC_DOT,
	CC_HASH,
	CC_SEMICOLON,
	CC_STAR,
	isQuoteCode,
	skipWhile,
} from "../chars.js";
import { isJSIdentifierCode, isLineSpaceCode, wordEnd } from "./chars.js";
import { CodeCursor } from "./cursor.js";
import { closingQuote, findMatchingBracket, skipTrivia } from "./scan.js";

/** The word that starts at `at`, or "" when none does ({@link wordEnd}). */
function wordAt(source: string, at: number): string {
	return source.slice(at, wordEnd(source, at));
}

/** One static `import` statement. */
export interface ImportStatement {
	/** The module it names, as written between its quotes. */
	readonly specifier: string;
	/** What it binds, as written between `import` and `from`: empty for `import "y"`. */
	readonly clause: string;
	/** Where its `import` keyword starts. */
	readonly start: number;
	/** Just past its end: the specifier, any `with { … }` attributes, and a `;` on the same line. */
	readonly end: number;
}

/** The statement whose `import` keyword stands at `start`, or null when the keyword opens none. */
function importAt(source: string, start: number): ImportStatement | null {
	const open = specifierAt(source, skipTrivia(source, start + "import".length));
	if (open === -1) return null;
	const close = closingQuote(source, open);
	if (close === -1) return null;
	let end = close + 1;
	const attributes = skipTrivia(source, end);
	const keyword = wordAt(source, attributes);
	if (keyword === "with" || keyword === "assert") {
		const brace = skipTrivia(source, attributes + keyword.length);
		const braceEnd =
			source.charCodeAt(brace) === CC_BRACE_OPEN ? findMatchingBracket(source, brace) : -1;
		if (braceEnd !== -1) end = braceEnd + 1;
	}
	const semicolon = skipWhile(source, end, isLineSpaceCode);
	if (source.charCodeAt(semicolon) === CC_SEMICOLON) end = semicolon + 1;
	const clause = source
		.slice(start + "import".length, open)
		.replace(/\bfrom\s*$/, "")
		.trim();
	return { specifier: source.slice(open + 1, close), clause, start, end };
}

/**
 * Where the specifier of the import clause starting at `clause` opens: at once
 * for `import "x"`, or after the clause's `from` — or -1 when the clause is not
 * one. A clause is names, `*`, `,` and `{ … }` lists, so anything else ends the
 * read: `import(…)`, `import.meta`, a string where a name should be.
 */
function specifierAt(source: string, clause: number): number {
	if (isQuoteCode(source.charCodeAt(clause))) return clause;
	let i = clause;
	while (i < source.length) {
		const code = source.charCodeAt(i);
		if (code === CC_BRACE_OPEN) {
			const close = findMatchingBracket(source, i);
			if (close === -1) return -1;
			i = skipTrivia(source, close + 1);
			continue;
		}
		if (isJSIdentifierCode(code)) {
			const word = wordAt(source, i);
			if (word === "from") {
				const quote = skipTrivia(source, i + word.length);
				if (isQuoteCode(source.charCodeAt(quote))) return quote;
			}
			i = skipTrivia(source, i + word.length);
			continue;
		}
		if (code !== CC_STAR && code !== CC_COMMA) return -1;
		i = skipTrivia(source, i + 1);
	}
	return -1;
}

/**
 * Every static `import` statement in a module, in source order — `import x
 * from "y"`, `import { a,\n b } from "y"`, `import "y"` — its keyword a word of
 * code that follows no `.` or `#`, which would make it a property name. One
 * written over several lines ends where its `from "…"` does.
 */
export function readImports(source: string): ImportStatement[] {
	const statements: ImportStatement[] = [];
	if (!source.includes("import")) return statements;
	const cursor = new CodeCursor(source);
	while (cursor.next()) {
		const { kind, start, end, before } = cursor;
		if (kind !== "word" || end - start !== "import".length || !source.startsWith("import", start)) {
			continue;
		}
		const previous = before < 0 ? -1 : source.charCodeAt(before);
		if (previous === CC_DOT || previous === CC_HASH) continue;
		const last = statements.at(-1);
		if (last !== undefined && start < last.end) continue;
		const statement = importAt(source, start);
		if (statement !== null) statements.push(statement);
	}
	return statements;
}
