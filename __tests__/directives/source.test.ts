/**
 * `@source` (directives/source.ts): a glob the scan reads, a negated one it
 * skips, or `inline("…")` — classes named in the stylesheet itself. Its body
 * is a pattern, not entries.
 */

import { describe, expect, it } from "vitest";
import { isExcludedInline, parseSource } from "../../src/directives/source.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import { readTheme } from "../helpers/engine/theme.js";

/** `@source <prelude>;` as its parser reads it, and what it reported. */
function sourceOf(prelude: string) {
	const { value: source, codes } = hearing((report) => parseSource(prelude, report));
	return { source, codes };
}

describe("an @source prelude", () => {
	it.each([
		['"./src/**/*.ts"', { kind: "glob", pattern: "./src/**/*.ts", negated: false }],
		['"src/**/*.{ts,tsx}"', { kind: "glob", pattern: "src/**/*.{ts,tsx}", negated: false }],
		['not "./node_modules/**/*"', { kind: "glob", pattern: "./node_modules/**/*", negated: true }],
		// `not` is a keyword, read in any case as CSS reads one.
		['NOT "./dist/**/*"', { kind: "glob", pattern: "./dist/**/*", negated: true }],
		[
			'inline("underline text-red-500")',
			{ kind: "inline", classes: ["underline", "text-red-500"] },
		],
		// A string with an escaped quote in it is read whole.
		['inline("a\\"b c")', { kind: "inline", classes: ['a\\"b', "c"] }],
	])("reads %s", (prelude, expected) => {
		expect(sourceOf(prelude)).toEqual({ source: expected, codes: [] });
	});

	it.each([
		// Written without its quotes, it is not read as a file glob either.
		["inline(underline)"],
		// One string, closed by the quote that opened it.
		[`inline("underline text-red-500')`],
		// A string that holds no class names nothing.
		['inline("")'],
		['inline("   ")'],
	])("refuses %s, which is no string of classes (RI-1055)", (prelude) => {
		expect(sourceOf(prelude)).toEqual({ source: null, codes: ["RI-1055"] });
	});

	it.each([
		["not"],
		['not"./x"'],
		['"a" "b"'],
		['"./a", "./b"'],
		["url(./a)"],
		["./unquoted/**"],
		['not inline("a")'],
		['not not "a"'],
	])("refuses %s, which would read as a positive pattern (RI-1055)", (prelude) => {
		// A positive pattern turns the default scan off.
		expect(sourceOf(prelude)).toEqual({ source: null, codes: ["RI-1055"] });
	});

	it("keeps an empty string a pattern, which the scan refuses (RI-1404)", () => {
		expect(sourceOf('""')).toEqual({
			source: { kind: "glob", pattern: "", negated: false },
			codes: [],
		});
	});

	it("tells `not inline(…)` from a negated pattern, for the migrator", () => {
		expect(isExcludedInline('not inline("a")')).toBe(true);
		expect(isExcludedInline('not "a"')).toBe(false);
	});
});

describe("@source in the theme", () => {
	it("adds each pattern and each inline list, in order", () => {
		const { theme, codes } = readTheme(
			'@source "./src/**/*.tsx";\n@source not "./dist/**";\n@source inline("p-4 flex");',
		);
		expect(codes).toEqual([]);
		expect(theme.sources).toEqual([
			{ kind: "glob", pattern: "./src/**/*.tsx", negated: false },
			{ kind: "glob", pattern: "./dist/**", negated: true },
			{ kind: "inline", classes: ["p-4", "flex"] },
		]);
	});

	it.each(['@source { "a"; "b" }', "@source { x: initial }", '@source "a" { b }'])(
		"takes its prelude alone, so %s is refused (RI-1055)",
		(css) => {
			const { theme, codes } = readTheme(css);
			expect(codes).toEqual(["RI-1055"]);
			expect(theme.sources).toEqual([]);
		},
	);

	it.each(["@source;", "@source {}", "@source { /* later */ }"])(
		"adds nothing for %s, which names nothing, and says so (RI-1055)",
		(css) => {
			// Dropped without a word, it read exactly like a source that took effect.
			const { theme, codes } = readTheme(css);
			expect(codes).toEqual(["RI-1055"]);
			expect(theme.sources).toEqual([]);
		},
	);

	it("adds nothing for an inline list it refuses", () => {
		const { theme, codes } = readTheme("@source inline(underline);");
		expect(codes).toEqual(["RI-1055"]);
		expect(theme.sources).toEqual([]);
	});
});
