// ---------------------------------------------------------------------------
// Import statements — the static imports of a module
// ---------------------------------------------------------------------------
// The one reader of a module's `import` statements, which the CLI asks when it
// adds an import to an app's entry or its Vite config (cli/source-edit.ts,
// cli/vite-setup.ts). Written on the JavaScript walkers (js-scan.ts), so an
// `import` in a comment or a string is none.

import { CC_SEMICOLON, isJSIdentifierCode, isLineSpaceCode, skipWhile } from "../chars.js";
import { closingQuote, findMatchingBracket, skipTrivia, walkCode } from "./scan.js";

/**
 * Whether the word at `at` is `word` standing alone: no identifier character on
 * either side, and no `.` or `#` before it, which would make it a property name
 * (`meta.import`) rather than a keyword.
 */
function isWordAt(source: string, at: number, word: string): boolean {
	if (!source.startsWith(word, at)) return false;
	const before = source.charCodeAt(at - 1);
	if (at > 0 && (isJSIdentifierCode(before) || source[at - 1] === "." || source[at - 1] === "#")) {
		return false;
	}
	const after = at + word.length;
	return after >= source.length || !isJSIdentifierCode(source.charCodeAt(after));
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
	const keyword = ["with", "assert"].find((word) => isWordAt(source, attributes, word));
	if (keyword !== undefined) {
		const brace = skipTrivia(source, attributes + keyword.length);
		const braceEnd = source[brace] === "{" ? findMatchingBracket(source, brace) : -1;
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

/** `'` or `"`: the quotes a module specifier is written in. */
const isSpecifierQuote = (ch: string | undefined): boolean => ch === "'" || ch === '"';

/**
 * Where the specifier of the import clause starting at `clause` opens: at once
 * for `import "x"`, or after the clause's `from` — or -1 when the clause is not
 * one. A clause is names, `*`, `,` and `{ … }` lists, so anything else ends the
 * read: `import(…)`, `import.meta`, a string where a name should be.
 */
function specifierAt(source: string, clause: number): number {
	if (isSpecifierQuote(source[clause])) return clause;
	let i = clause;
	while (i < source.length) {
		const ch = source[i];
		if (ch === "{") {
			const close = findMatchingBracket(source, i);
			if (close === -1) return -1;
			i = skipTrivia(source, close + 1);
			continue;
		}
		if (isWordAt(source, i, "from")) {
			const quote = skipTrivia(source, i + "from".length);
			if (isSpecifierQuote(source[quote])) return quote;
		}
		if (!isJSIdentifierCode(source.charCodeAt(i)) && ch !== "*" && ch !== ",") return -1;
		i = skipTrivia(source, i + 1);
	}
	return -1;
}

/**
 * Every static `import` statement in a module, in source order — `import x
 * from "y"`, `import { a,\n b } from "y"`, `import "y"` — read as code by
 * `walkCode`, so an `import` in a comment or a string is none, and one written
 * over several lines ends where its `from "…"` does.
 */
export function readImports(source: string): ImportStatement[] {
	const keywords: number[] = [];
	let next = source.indexOf("import");
	if (next === -1) return [];
	walkCode(source, {
		code(start, end) {
			while (next !== -1 && next < start) next = source.indexOf("import", next + 1);
			while (next !== -1 && next + "import".length <= end) {
				if (isWordAt(source, next, "import")) keywords.push(next);
				next = source.indexOf("import", next + 1);
			}
		},
	});
	const statements: ImportStatement[] = [];
	for (const start of keywords) {
		const last = statements.at(-1);
		if (last !== undefined && start < last.end) continue;
		const statement = importAt(source, start);
		if (statement !== null) statements.push(statement);
	}
	return statements;
}
