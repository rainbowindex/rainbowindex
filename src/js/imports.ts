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
	isUnicodeSpaceCode,
	skipWhile,
} from "../chars.js";
import { isLineSpaceCode, isLineTerminatorCode } from "./chars.js";
import { CodeCursor } from "./cursor.js";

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

/**
 * Where a statement's read stands, token by token on the one cursor:
 * - `code` — between statements, looking for an `import` word;
 * - `clause` — past `import`, reading names, `*`, `,` and `{ … }` lists until
 *   the specifier's quote, which opens the clause or follows a word `from`;
 *   `from` is where that word starts, or -1;
 * - `tail` — past the specifier: `with`/`assert` attributes, then a `;` on the
 *   same line. Its `step` says which of them is next.
 * A `{ … }` list is passed over whole: `depth` is the cursor's depth outside it.
 */
type Reading =
	| { readonly at: "code" }
	| {
			readonly at: "clause";
			readonly start: number;
			/** Whether a name, `*`, `,` or list was read: `import "y"` has none. */
			named: boolean;
			from: number;
			depth: number | null;
	  }
	| {
			readonly at: "tail";
			readonly statement: { -readonly [K in keyof ImportStatement]: ImportStatement[K] };
			step: "attributes" | "brace" | "in-brace" | "semicolon";
			depth: number;
	  };

const BETWEEN: Reading = { at: "code" };

/** Whether `code` may stand between an import clause's names: JavaScript whitespace, `*` or `,`. */
function isClauseCode(code: number): boolean {
	return code === CC_STAR || code === CC_COMMA || isUnicodeSpaceCode(code);
}

/**
 * Every static `import` statement in a module, in source order — `import x
 * from "y"`, `import { a,\n b } from "y"`, `import "y"` — its keyword a word of
 * code that follows no `.` or `#`, which would make it a property name. One
 * written over several lines ends where its `from "…"` does.
 *
 * One walk of the lexer reads the whole statement: a clause is names, `*`, `,`
 * and `{ … }` lists, so any other token ends the read — `import(…)`,
 * `import.meta`, a string where a name should be — and is read again as code.
 * A comment anywhere in the statement is passed over.
 */
export function readImports(source: string): ImportStatement[] {
	const statements: ImportStatement[] = [];
	if (!source.includes("import")) return statements;
	const cursor = new CodeCursor(source);
	let reading: Reading = BETWEEN;
	/** The statement read to its end; the token in hand is past it, and is read again as code. */
	const finish = (): void => {
		if (reading.at === "tail") statements.push(reading.statement);
		reading = BETWEEN;
	};
	let again = false;
	while (again || cursor.next()) {
		again = false;
		const { kind, start, end } = cursor;
		// A comment stands for nothing inside a statement, as whitespace does.
		if (kind === "comment") continue;
		switch (reading.at) {
			case "code": {
				if (
					kind !== "word" ||
					end - start !== "import".length ||
					!source.startsWith("import", start)
				) {
					break;
				}
				const previous = cursor.before < 0 ? -1 : source.charCodeAt(cursor.before);
				if (previous === CC_DOT || previous === CC_HASH) break;
				reading = { at: "clause", start, named: false, from: -1, depth: null };
				break;
			}
			case "clause": {
				if (reading.depth !== null) {
					if (kind === "close" && cursor.depth === reading.depth) reading.depth = null;
					break;
				}
				if (kind === "quoted") {
					if (!cursor.terminated || (reading.named && reading.from === -1)) {
						reading = BETWEEN;
						again = true;
						break;
					}
					const clauseEnd = reading.from === -1 ? start : reading.from;
					reading = {
						at: "tail",
						statement: {
							specifier: source.slice(start + 1, end - 1),
							clause: source.slice(reading.start + "import".length, clauseEnd).trim(),
							start: reading.start,
							end,
						},
						step: "attributes",
						depth: 0,
					};
					break;
				}
				if (kind === "word") {
					reading.named = true;
					reading.from = source.startsWith("from", start) && end - start === 4 ? start : -1;
					break;
				}
				if (kind === "open" && source.charCodeAt(start) === CC_BRACE_OPEN) {
					reading.depth = cursor.depth - 1;
					reading.named = true;
					reading.from = -1;
					break;
				}
				if (kind === "code" && everyCode(source, start, end, isClauseCode)) {
					if (!everyCode(source, start, end, isUnicodeSpaceCode)) reading.named = true;
					break;
				}
				reading = BETWEEN;
				again = true;
				break;
			}
			case "tail": {
				const { statement } = reading;
				switch (reading.step) {
					case "attributes":
					case "semicolon": {
						if (kind === "code") {
							const semicolon = skipWhile(source, start, isLineSpaceCode);
							// A line comment runs through its line's end, so what follows one is on the next line.
							const sameLine = !isLineTerminatorCode(source.charCodeAt(start - 1));
							if (sameLine && semicolon < end && source.charCodeAt(semicolon) === CC_SEMICOLON) {
								statement.end = semicolon + 1;
								finish();
							} else if (
								reading.step === "semicolon" ||
								!everyCode(source, start, end, isUnicodeSpaceCode)
							) {
								finish();
							}
							break;
						}
						const word = kind === "word" ? source.slice(start, end) : "";
						if (reading.step === "attributes" && (word === "with" || word === "assert")) {
							reading.step = "brace";
							break;
						}
						finish();
						again = true;
						break;
					}
					case "brace":
						if (kind === "code" && everyCode(source, start, end, isUnicodeSpaceCode)) break;
						if (kind === "open" && source.charCodeAt(start) === CC_BRACE_OPEN) {
							reading.step = "in-brace";
							reading.depth = cursor.depth - 1;
							break;
						}
						finish();
						again = true;
						break;
					case "in-brace":
						if (kind === "close" && cursor.depth === reading.depth) {
							statement.end = end;
							reading.step = "semicolon";
						}
						break;
				}
				break;
			}
		}
	}
	finish();
	return statements;
}

/** Whether every character of `source` from `start` to `end` passes `test`. */
function everyCode(
	source: string,
	start: number,
	end: number,
	test: (code: number) => boolean,
): boolean {
	for (let i = start; i < end; i++) if (!test(source.charCodeAt(i))) return false;
	return true;
}
