/**
 * A character code is named once, in src/chars.ts, which promises that "a code
 * is named here once": a reader compares a code with `CC_HYPHEN` or asks
 * `isDigitCode`, and never re-spells `0x2d` or `48` beside it. This reads every
 * module under `src/` for a code compared with a number, and fails on a new
 * one. A comparison with a range no ASCII name covers — the byte-order mark,
 * the surrogates, the end of an ASCII lookup table — is listed with why.
 */

import { expect, it } from "vitest";
import { readRepoFile, sourceFiles } from "../helpers/checkout/repo.js";

/** A code, read or held, compared with a numeric literal. */
const NUMERIC_COMPARE =
	/\b(?:code|charCodeAt\([^)]*\))\s*(?:===|!==|>=|<=|<|>)\s*(?:0x[0-9a-fA-F]+|\d{2,})\b/;

/** The numeric comparisons that name no ASCII character, by module, with why each stands. */
const ALLOWED: Readonly<Record<string, { readonly count: number; readonly why: string }>> = {
	"src/io.ts": { count: 1, why: "U+FEFF, the byte-order mark a file may open with" },
	"src/css/lexer.ts": { count: 1, why: "128, the size of the ASCII stop table a walk indexes" },
	"src/css/escape.ts": { count: 1, why: "the surrogate range a hex escape may not name" },
	"src/vocabulary/grammar.ts": { count: 1, why: "128, the size of the ASCII syntax table" },
	"src/vocabulary/groups.ts": {
		count: 2,
		why: "128, the ASCII table's size, and U+FFFF, past which a code point is two code units",
	},
	"src/vocabulary/rule-text.ts": { count: 1, why: "the C0 and C1 control ranges" },
};

it("names every character code it compares, or lists why the number stands", () => {
	const found: Record<string, number> = {};
	for (const file of sourceFiles()) {
		if (file === "src/chars.ts" || file.includes(".generated.")) continue;
		const count = readRepoFile(file)
			.split("\n")
			.filter((line) => NUMERIC_COMPARE.test(line)).length;
		if (count > 0) found[file] = count;
	}
	expect(found).toEqual(
		Object.fromEntries(Object.entries(ALLOWED).map(([file, { count }]) => [file, count])),
	);
});
