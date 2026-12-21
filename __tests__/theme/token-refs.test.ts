/**
 * The token scan (theme/tokens/token-refs.ts): every `var(--<family>-<name>)` a
 * stylesheet reads, recorded under the family whose `:root` variable it names,
 * in the one name grammar the directives accept a key in (css/names.ts) — so
 * no variable a rule still reads is pruned from `:root`. What `:root` then
 * writes is __tests__/compile/token-layer.test.ts.
 */

import { describe, expect, it } from "vitest";
import { rows } from "../helpers/kit/rows.js";
import { CSS_NAME_RE } from "../../src/css/names.js";
import { colorVariableName } from "../../src/theme/color/colors.js";
import { stopsByRamp } from "../../src/vocabulary/colors.js";
import {
	COLOR_VAR_REF_RE,
	createTokenUsage,
	recordTokenReferences,
	type TokenUsage,
	VARIABLE_REF_RE,
} from "../../src/theme/tokens/token-refs.js";
import { THEME_VARIABLES } from "../../src/theme/tokens/variables.js";

/**
 * The families whose tokens `:root` writes only when a stylesheet reads them
 * (theme/tokens/variables.ts): the ones the token scan records, each in its own set.
 */
const READ_FAMILIES = THEME_VARIABLES.flatMap(({ prefix, write }) =>
	typeof write === "string" ? [] : [{ prefix, used: write.demand }],
);

/** What the token scan records `css` as reading, from nothing recorded before. */
function usageOf(css: string): TokenUsage {
	const usage = createTokenUsage();
	recordTokenReferences(css, usage);
	return usage;
}

/** What the token scan records `css` as reading in the family of `prefix`. */
function namesRead(prefix: string, css: string): string[] {
	const found = READ_FAMILIES.find((row) => row.prefix === prefix);
	if (found === undefined) throw new Error(`no token family "${prefix}"`);
	return [...usageOf(css)[found.used]];
}

/** The names `pattern` reads in `input`. */
const namesIn = (input: string, pattern: RegExp): string[] =>
	[...input.matchAll(pattern)].map((match) => match[1]);

/** Every palette stop `css` reads, as `[name, stop]` pairs. */
function stopsRead(css: string): [string, number][] {
	return [...stopsByRamp(usageOf(css).usedColorNames)].flatMap(([name, stops]) =>
		[...stops].map((stop): [string, number] => [name, stop]),
	);
}

describe("a reference", () => {
	it.each(["ふわっ", "café", "Ярлык", "a_B-1", "DEFAULT"])(
		"reads %s, a name CSS_NAME_RE holds a key to, whole",
		(name) => {
			// A reference pattern narrower than the predicate that validates a key
			// prunes a variable out from under live CSS.
			expect(CSS_NAME_RE.test(name)).toBe(true);
			expect(namesIn(`var(--color-${name})`, COLOR_VAR_REF_RE)).toEqual([name]);
			expect(namesRead("shadow", `var(--shadow-${name})`)).toEqual([name]);
		},
	);

	it.each(READ_FAMILIES.map((row) => row.prefix))(
		"reads a non-ASCII name in the --%s family, as the directives accept one",
		(prefix) => {
			expect(namesRead(prefix, `var(--${prefix}-ふわっ, 0) var(--${prefix}-café)`)).toEqual([
				"ふわっ",
				"café",
			]);
		},
	);

	it.each(READ_FAMILIES.map((row) => row.prefix))(
		"reads a --%s variable whether or not it carries a fallback",
		(prefix) => {
			expect(namesRead(prefix, `var(--${prefix}-a_B-1, 0) var(--${prefix}-c)`)).toEqual([
				"a_B-1",
				"c",
			]);
		},
	);

	it.each(READ_FAMILIES.map((row) => row.prefix))(
		"reads the --%s family in any spelling CSS reads a call in",
		(prefix) => {
			expect(
				namesRead(prefix, `VAR(--${prefix}-a) var( --${prefix}-b ) Var(\n\t--${prefix}-c\n, 0)`),
			).toEqual(["a", "b", "c"]);
		},
	);

	it("holds a custom property's name to its case, as CSS does", () => {
		expect(namesRead("shadow", "var(--SHADOW-a) var(--Shadow-b)")).toEqual([]);
		expect(namesRead("shadow", "var(--shadow-A)")).toEqual(["A"]);
	});

	it("dispatches on a first dash that ends every family's prefix", () => {
		for (const { prefix } of READ_FAMILIES) expect(prefix, prefix).not.toContain("-");
	});

	it("reads no variable with no family, and no family with no name", () => {
		expect(namesRead("shadow", "var(--shadow) var(--shadow-) var(---shadow-a)")).toEqual([]);
		const usage = createTokenUsage();
		expect(recordTokenReferences("var(--spacing) var(--rounded-sm) var(--x-y)", usage)).toBe(false);
	});

	it("reads no comment", () => {
		expect(namesRead("shadow", "/* var(--shadow-a) */ var(/* c */ --shadow-b)")).toEqual(["b"]);
	});

	it("is one grammar for a palette's variable alone", () => {
		expect(colorVariableName("var(--color-brand)")).toBe("brand");
		expect(colorVariableName("var( --color-brand )")).toBe("brand");
		expect(colorVariableName("VAR(--color-brand)")).toBe("brand");
		expect(colorVariableName("var(--color-brand, red)")).toBeNull();
		expect(colorVariableName("var(--color-a) var(--color-b)")).toBeNull();
		expect(colorVariableName("var(--other)")).toBeNull();
		expect(VARIABLE_REF_RE.flags).toBe("gu");
	});

	it("reads a palette's colour with a fallback, a nested one included", () => {
		const input =
			"var(--color-foo, red) var(--color-base, var(--color-two)) var(--color-red-500, blue)";
		expect(namesIn(input, COLOR_VAR_REF_RE)).toEqual(["foo", "base", "two", "red-500"]);
		expect(stopsRead(input)).toEqual([["red", 500]]);
		expect(stopsRead("var(--color-ふわっ-600)")).toEqual([["ふわっ", 600]]);
	});

	it("reads a text size's leading as the size", () => {
		const leading = "var(--text-body-sm-leading) var(--text-lg-leading, 1.5)";
		expect(namesRead("text", leading)).toEqual(["body-sm", "lg"]);
	});

	it("reads a font slot's settings as the slot, whose output writes them", () => {
		// The row lists the suffixes its variables add (theme/tokens/variables.ts).
		const settings = "var(--font-sans--features) var(--font-code--variations, normal)";
		expect(namesRead("font", settings)).toEqual(["sans", "code"]);
		expect(namesRead("font", "var(--font-my--slot)")).toEqual(["my--slot"]);
		expect(namesRead("text", "var(--text--leading)")).toEqual(["-leading"]);
	});

	it("reads the uppercase DEFAULT token", () => {
		// Bare `shadow` emits `var(--shadow-DEFAULT)`. A scan that cannot see that
		// reference prunes the token and leaves the class painting the `0 0 #0000`
		// fallback — see the pruning test in __tests__/compile/token-scan.test.ts.
		expect(namesRead("shadow", "var(--shadow-DEFAULT) var(--shadow-md)")).toEqual([
			"DEFAULT",
			"md",
		]);
	});

	it("is read by a shared pattern that keeps no position between readers", () => {
		const input = "var(--color-md) var(--color-layer-1)";
		expect([...input.matchAll(COLOR_VAR_REF_RE)]).toHaveLength(2);
		expect([...input.matchAll(COLOR_VAR_REF_RE)]).toHaveLength(2);
		expect(COLOR_VAR_REF_RE.lastIndex).toBe(0);
	});
});

describe("a palette stop", () => {
	it("is read off a whole colour name", () => {
		expect(stopsRead("var(--color-paper) var(--color-theme-22) var(--color-red-ish-500)")).toEqual([
			["theme", 22],
			["red-ish", 500],
		]);
	});

	it("is read off every palette name @color accepts", () => {
		// `CSS_NAME_RE` admits underscores, uppercase, and segments that start
		// with a digit. A stop read through a narrower hue grammar was never
		// recorded for such a palette, and every one of its stops was pruned.
		expect(
			stopsRead(
				"var(--color-brand_2-600) var(--color-card-2x-100) var(--color-accent-2-500) var(--color-Ui-50, red)",
			),
		).toEqual([
			["brand_2", 600],
			["card-2x", 100],
			["accent-2", 500],
			["Ui", 50],
		]);
	});
});

describe("recordTokenReferences", () => {
	/** The whole token names a text declaration read. */
	const textRead = (css: string): string[] => [...usageOf(css).usedTextColorNames];

	describe("reads the colours a text declaration writes, and only those", () => {
		rows(
			[
				[".h{color:var(--color-bad)}", ["bad"]],
				// `-webkit-text-fill-color` overrides `color` wherever both are set, so
				// it paints the text too — the APCA check has to see it.
				[".h{-webkit-text-fill-color:var(--color-bad)}", ["bad"]],
				// A commented-out declaration paints nothing; the property names the
				// grammar excludes are excluded by the boundary in front of them.
				[".h{ /* color: var(--color-bad) */ background: red }", []],
				["/* color: var(--color-bad) */\n.h{ color: var(--color-ok) }", ["ok"]],
				[".h{background-color:var(--color-bad)}", []],
				[".h{border-color:var(--color-bad)}", []],
				[".h{caret-color:var(--color-bad)}", []],
				[".h{text-decoration-color:var(--color-bad)}", []],
				[".h{--x-color:var(--color-bad)}", []],
				// The property as CSS reads it, spelled however the author spelled it.
				[".h{color : var(--color-bad)}", ["bad"]],
				[".h{COLOR:var(--color-bad)}", ["bad"]],
				[".h{color:VAR( --color-bad )}", ["bad"]],
				[".h{--color:var(--color-bad)}", []],
				["a:hover{background:var(--color-bad)}", []],
				["@media (color: var(--color-bad)) { .h { fill: red } }", []],
			],
			(css, read) => {
				expect(textRead(css)).toEqual(read);
			},
		);
	});

	it("reads nothing at all in a comment: restoring the line is an edit, which compiles again", () => {
		expect([...usageOf(".h{ /* color: var(--color-bad) */ }").usedColorNames]).toEqual([]);
	});

	it("says whether a read added anything", () => {
		const usage = createTokenUsage();
		expect(recordTokenReferences("var(--duration-slow) var(--color-red-500)", usage)).toBe(true);
		expect(recordTokenReferences("var(--duration-slow, 1s) var(--color-red-500)", usage)).toBe(
			false,
		);
		expect(recordTokenReferences("color: red", usage)).toBe(false);
	});
});
