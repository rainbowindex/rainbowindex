/**
 * The canonical CSS readers, and the consumers that read through them: one
 * opacity reading, one whitespace set, one name class for a `var()` reference
 * and one comment rewriter. Each case is an edge only the canonical reader
 * gets right, pinned at a consumer, so a consumer that reads it its own way
 * fails here.
 */

import { describe, expect, it } from "vitest";
import {
	CSS_WHITESPACE_CLASS,
	isCSSWhitespace,
	skipWhile,
	skipWhileBack,
	trimCSSWhitespace,
} from "../../src/chars.js";
import { mixColorAlpha, readAlpha } from "../../src/css/alpha.js";
import { blankSpan, replaceTrivia } from "../../src/css/comments.js";
import { VALUE_TEXT } from "../../src/css/lexer.js";
import { withAlphaSlotFactor } from "../../src/utilities/effects/shadow-slots.js";
import { stripCSSComments } from "../../src/project/strip-comments.js";
import { VARIABLE_REF_RE } from "../../src/theme/token-refs.js";
import { readPreamble } from "../../src/directives/font-family.js";
import { extractDirectives } from "../../src/directives/extract.js";
import { withCode } from "../helpers/diagnostics.js";
import { functionValue } from "../helpers/functions.js";
import { readTheme, themeOf } from "../helpers/theme.js";
import { readAlphaModifier } from "../../src/utilities/modifier.js";
import { DISCARD } from "../../src/report.js";

const THEME = themeOf("@color { red: 0.2 20; }");

describe("alpha: one reading for every surface", () => {
	it("passes `--alpha(red / 50x)` through as the utility path passes `[50x]`, instead of 50%", () => {
		// The utility path: a bracketed modifier that is not a number is CSS for
		// the browser, and a bare one names no alpha, so the class emits nothing.
		expect(readAlphaModifier("[50x]", THEME)).toBe("50x");
		expect(readAlphaModifier("50x", THEME)).toBeNull();
		// `--alpha()` has to leave a value, so it takes the bracket's reading.
		expect(functionValue("--alpha(red / 50x)", THEME)).toBe(
			"color-mix(in oklab, red 50x, transparent)",
		);
	});

	it.each([
		["", null],
		["50", 50],
		[".5", 50],
		["0.50", 50],
		["12.5%", 12.5],
		["200%", 100],
		["50x", "50x"],
		["var(--o)", "var(--o)"],
		["-0.5", 0],
		["+.5", 50],
		["5e1", 50],
		["1E-1", 10],
	] as const)("reads %j as %j", (text, alpha) => {
		expect(readAlpha(text)).toBe(alpha);
	});

	it("reads CSS number grammar inside brackets, and keeps a bare modifier to the class spelling", () => {
		expect(readAlphaModifier("[-0.5]", THEME)).toBe(0);
		expect(readAlphaModifier("[5e1]", THEME)).toBe(50);
		expect(readAlphaModifier("5e1", THEME)).toBeNull();
		expect(readAlphaModifier("-0.5", THEME)).toBeNull();
		expect(functionValue("--alpha(red / -0.5)", THEME)).toBe(
			"color-mix(in oklab, red 0%, transparent)",
		);
	});

	it("reads a `@color` value's own `/alpha` the same way", () => {
		const { colors } = themeOf("@color { soft: #ff0000/.5; half: #ff0000/0.50; }");
		expect(colors.soft).toEqual({
			type: "explicit",
			value: "color-mix(in oklab, #ff0000 50%, transparent)",
		});
		expect(colors.half).toEqual(colors.soft);
	});

	it("writes the shadow alpha slot as the one mix, keyword refusal included", () => {
		expect(withAlphaSlotFactor("red", "--ri-shadow-alpha")).toBe(
			mixColorAlpha("red", "var(--ri-shadow-alpha, 100%)"),
		);
		expect(withAlphaSlotFactor("inherit", "--ri-shadow-alpha")).toBe("inherit");
		expect(mixColorAlpha("red", null)).toBe("color-mix(in oklab, red, transparent)");
	});
});

describe("CSS whitespace: one set", () => {
	it("is exactly CSS's five characters, as the predicate and as the pattern class", () => {
		const pattern = new RegExp(`^${CSS_WHITESPACE_CLASS}$`);
		const byPredicate: number[] = [];
		const byPattern: number[] = [];
		for (let code = 0; code <= 0xffff; code++) {
			if (isCSSWhitespace(code)) byPredicate.push(code);
			if (pattern.test(String.fromCharCode(code))) byPattern.push(code);
		}
		expect(byPredicate).toEqual([0x09, 0x0a, 0x0c, 0x0d, 0x20]);
		expect(byPattern).toEqual(byPredicate);
	});

	it("trims what `String#trim` trims of ASCII layout, and keeps a no-break space and a vertical tab", () => {
		expect(trimCSSWhitespace(" \t\n\r\f a b \f\r\n\t ")).toBe("a b");
		expect(trimCSSWhitespace("\u00a0a\u00a0")).toBe("\u00a0a\u00a0");
		expect(trimCSSWhitespace("\va\v")).toBe("\va\v");
		expect(skipWhile("  \ta", 0, isCSSWhitespace)).toBe(3);
	});

	it("skips backwards to the last character the predicate refuses, never reading the floor", () => {
		expect(skipWhileBack("a \t ", 3, isCSSWhitespace)).toBe(0);
		expect(skipWhileBack("  \t", 2, isCSSWhitespace)).toBe(-1);
		// `=` at the floor is not read, so the walk stops above it.
		expect(skipWhileBack("=  ", 2, isCSSWhitespace, 0)).toBe(0);
		expect(skipWhileBack("x=  ", 3, isCSSWhitespace, 0)).toBe(1);
	});

	it("trims the CSS whitespace around every directive's body, whatever its type", () => {
		for (const type of ["color", "spacing", "utility x", "animate"]) {
			const [directive] = extractDirectives(`@${type} {\n\t\f a: b; \r\n}`, DISCARD);
			expect(directive.body, type).toBe("a: b;");
		}
	});

	it("reads a CSS-wide keyword through CSS whitespace only", () => {
		expect(mixColorAlpha(" inherit\n", 50)).toBeNull();
		expect(mixColorAlpha("\u00a0inherit", 50)).toBe(
			"color-mix(in oklab, \u00a0inherit 50%, transparent)",
		);
	});
});

describe("names: one class for a reference", () => {
	it("raises RI-1109 for a non-ASCII generative name exactly as for an ASCII one", () => {
		const warnings = (name: string) =>
			withCode(readTheme(`@color { ${name}: 0.2 20; duo: ${name} / ${name}; }`), "RI-1109");
		const ascii = warnings("brand");
		expect(ascii.length).toBeGreaterThan(0);
		expect(warnings("café")).toEqual(ascii.map((w) => w.replaceAll("brand", "café")));
	});

	it("resolves a `@shadow` alias to a non-ASCII token, and reports one that is missing", () => {
		expect(themeOf("@shadow { café: 0 1px 2px red; soft: shadow-café; }").shadows.soft).toBe(
			"var(--shadow-café)",
		);
		const missing = readTheme("@shadow { soft: shadow-crème; }");
		expect(missing.codes).toEqual(["RI-1123"]);
		expect(withCode(missing, "RI-1123")).toEqual([expect.stringContaining('"crème"')]);
	});

	it("reads a reference by the one grammar, fallback and CSS whitespace included", () => {
		const read = (css: string) => [...css.matchAll(VARIABLE_REF_RE)].map((m) => m[1]);
		expect(read("var(--a) var(--ふわっ, 0) var(--b\n) var(--c\u00a0)")).toEqual([
			"a",
			"ふわっ",
			"b",
		]);
	});

	it("keeps a `@font` family that names a non-ASCII variable as the reference it is", () => {
		// What a slot's family reads as, before the slot is built from it.
		const kind = (family: string) => readPreamble(family, undefined, "sans", DISCARD).kind;
		expect(kind("var(--font-café)")).toBe("reference");
		expect(kind("VAR(--Font-X, serif)")).toBe("reference");
		expect(kind("env(--brand-font, sans-serif)")).toBe("reference");
		// Still a trust boundary: nothing that could leave the declaration.
		expect(kind("var(--x;})")).not.toBe("reference");
		expect(kind("var(--x, a}b)")).not.toBe("reference");
	});
});

describe("comment rewriters: one primitive", () => {
	it("replaces comments, strings, or both, and keeps what a replacer declines", () => {
		const css = `a /* c */ "s/*" b /*! keep */ 'q'`;
		expect(replaceTrivia(css, { ...VALUE_TEXT, comment: () => "" })).toBe(`a  "s/*" b  'q'`);
		const spaces = blankSpan(css);
		expect(replaceTrivia(css, { ...VALUE_TEXT, comment: spaces, string: spaces })).toHaveLength(
			css.length,
		);
		expect(
			replaceTrivia(css, {
				...VALUE_TEXT,
				comment: (start) => (css.startsWith("/*!", start) ? undefined : ""),
			}),
		).toBe(`a  "s/*" b /*! keep */ 'q'`);
		expect(replaceTrivia("a b", { ...VALUE_TEXT, comment: () => "" })).toBe("a b");
	});

	it("blanks a span to spaces, keeping every line break of each kind when asked", () => {
		const css = 'a /* x\r\ny\rz\u2028w */ "s\\\nt" b';
		const blanked = (keepLineBreaks: boolean) => {
			const spaces = blankSpan(css, { keepLineBreaks });
			return replaceTrivia(css, { ...VALUE_TEXT, comment: spaces, string: spaces });
		};
		expect(blanked(false)).toBe(`a ${" ".repeat(css.length - 4)} b`);
		// A carriage return alone is a line break too: the editor's blank once kept only `\n`.
		expect(blanked(true)).toBe(`a ${"    \r\n \r \u2028    "} ${"   \n  "} b`);
	});

	it("strips a package stylesheet's comments as before: notices kept, tokens kept apart", () => {
		expect(stripCSSComments("a{b:1px/*c*/solid}/*! MIT */")).toBe("a{b:1px solid}/*! MIT */");
		expect(stripCSSComments("/*! only */a{}")).toBe("/*! only */a{}");
	});
});
