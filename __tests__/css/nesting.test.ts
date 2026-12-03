/**
 * What each CSS reader in `css/` does at a nesting edge or an `!important`
 * spelling, as one table per question.
 *
 * `walk` counts parentheses, brackets and braces apart, and every splitter
 * reads its depth from there; a trailing `!important` is read by one reader,
 * `splitImportant`, for a declaration and a shadow layer alike. The edges are
 * where those shared readers could differ, so the edges are pinned here, each
 * reader's answer a column: a change to one column is then a decision, not an
 * accident. These tables are where the splitters' and `closingBrace`'s edges
 * live; css/lexer.test.ts holds the walk's own options, such as how `//` reads.
 */

import { describe, expect, it } from "vitest";
import { closingBrace, stopsAt, STYLESHEET, VALUE_TEXT, walk } from "../../src/css/lexer.js";
import { splitTopLevel, topLevelIndexOf } from "../../src/css/top-level.js";
import { parseDeclaration, splitImportant } from "../../src/css/rule-body.js";
import { withShadowColorSlotLayers } from "../../src/utilities/effects/shadow-layer.js";

/** The parenthesis depth `walk` reports at each comma of `text`. */
function parensAtCommas(text: string): number[] {
	const depths: number[] = [];
	walk(
		text,
		0,
		(_code, _i, parens) => {
			depths.push(parens);
			return false;
		},
		{ ...VALUE_TEXT, stops: stopsAt(",") },
	);
	return depths;
}

describe("a comma at the top level", () => {
	// text, splitTopLevel(",") parts, topLevelIndexOf(","), walk's `parens` at each comma
	const NESTING: ReadonlyArray<readonly [string, readonly string[], number, readonly number[]]> = [
		["(a, b), c", ["(a, b)", " c"], 6, [1, 0]],
		["[a, b], c", ["[a, b]", " c"], 6, [0, 0]],
		["{b, c}, d", ["{b, c}", " d"], 6, [0, 0]],
		["f(x, [y, {z}]), w", ["f(x, [y, {z}])", " w"], 14, [1, 1, 0]],
		["url(a,b), c", ["url(a,b)", " c"], 8, [1, 0]],
		// A mismatched closer closes nothing: a `]` is no `)`, as CSS reads it.
		["(], a", ["(], a"], -1, [1]],
		// A stray closer is clamped; an unclosed opener holds the rest.
		["a), b", ["a)", " b"], 2, [0]],
		["(a, b", ["(a, b"], -1, [1]],
		// What hides a comma: an escape, a string, a comment.
		["a\\,b, c", ["a\\,b", " c"], 4, [0]],
		["'a, b', c", ["'a, b'", " c"], 6, [0]],
		["(a /* , */ b), c", ["(a /* , */ b)", " c"], 13, [0]],
		[
			'a, f(b, c), "d, e", /* f, */ g',
			["a", " f(b, c)", ' "d, e"', " /* f, */ g"],
			1,
			[0, 1, 0, 0],
		],
	];

	it.each(NESTING)("%j: the readers' answers", (text, parts, index, parens) => {
		expect({
			split: splitTopLevel(text, ",", VALUE_TEXT),
			index: topLevelIndexOf(text, ","),
			parens: parensAtCommas(text),
		}).toEqual({ split: parts, index, parens });
	});

	it("is the same comma to both splitters", () => {
		const differ = NESTING.filter(([text]) => {
			const parts = splitTopLevel(text, ",", VALUE_TEXT);
			const index = topLevelIndexOf(text, ",");
			return (parts.length > 1 ? parts[0].length : -1) !== index;
		}).map(([text]) => text);
		expect(differ, "count depth the same way in both").toEqual([]);
	});
});

describe("a closing brace", () => {
	// text, closingBrace from the first `{`
	const BRACES: ReadonlyArray<readonly [string, number]> = [
		["{a{b}c}d", 6],
		["{a'}'b}c", 6],
		["{a/*}*/b}c", 8],
		["{a\\}b}c", 5],
		['{ a: "}"; /* } */ }', 18],
		["{a", -1],
	];

	it.each(BRACES)("%j closes at %i", (text, at) => {
		expect(closingBrace(text, 0, STYLESHEET)).toBe(at);
	});
});

describe("a trailing `!important`", () => {
	// spelling, splitImportant's flag as written, parseDeclaration's value and
	// flag, withShadowColorSlotLayers' layer
	const IMPORTANT: ReadonlyArray<readonly [string, string | null, string, boolean, string]> = [
		["!important", "!important", "red", true, "0 1px 2px var(--c, currentColor) !important"],
		["! important", "! important", "red", true, "0 1px 2px var(--c, currentColor) ! important"],
		["!IMPORTANT", "!IMPORTANT", "red", true, "0 1px 2px var(--c, currentColor) !IMPORTANT"],
		["!important ", "!important", "red", true, "0 1px 2px var(--c, currentColor) !important"],
		["! important  ", "! important", "red", true, "0 1px 2px var(--c, currentColor) ! important"],
		// Touching the value: still the flag.
		["@!important", "!important", "red", true, "0 1px 2px var(--c, currentColor) !important"],
		// No bang: a word, which a shadow layer reads as its colour.
		["important", null, "red important", false, "0 1px 2px var(--c, important)"],
	];
	/** `red` and `0 1px 2px` with the spelling after them; `@` joins them with no space. */
	const spelled = (base: string, spelling: string) =>
		spelling.startsWith("@") ? `${base}${spelling.slice(1)}` : `${base} ${spelling}`;

	it.each(IMPORTANT)("%j: the readers' answers", (spelling, flag, value, important, layer) => {
		const declaration = parseDeclaration(`color: ${spelled("red", spelling)}`);
		expect({
			split: splitImportant(spelled("red", spelling)),
			value: declaration?.value,
			important: declaration?.important ?? false,
			layers: withShadowColorSlotLayers(spelled("0 1px 2px", spelling), "--c"),
		}).toEqual({
			split: { value: flag === null ? spelled("red", spelling) : "red", important: flag },
			value,
			important,
			layers: [layer],
		});
	});

	it("is the same flag to both readers", () => {
		const differ = IMPORTANT.filter(([spelling]) => {
			const flagged = parseDeclaration(`color: ${spelled("red", spelling)}`)?.important ?? false;
			const [layer] = withShadowColorSlotLayers(spelled("0 1px 2px", spelling), "--c");
			return flagged !== /!\s*important$/i.test(layer);
		}).map(([spelling]) => spelling);
		expect(differ, "read a trailing `!important` one way in both").toEqual([]);
	});
});
