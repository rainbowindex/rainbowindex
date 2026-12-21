/**
 * What a CSS name is made of (src/css/names.ts): the code half a reader of CSS
 * structure walks — where a name ends, whether text is one identifier — and the
 * pattern half every reader of a name in running text splices, letters, marks
 * and digits past ASCII included. A name past ASCII has to read the same at
 * every reader that splices the class, so those readers are a table's columns.
 */

import { describe, expect, it } from "vitest";
import {
	CSS_CUSTOM_IDENT_RE,
	CSS_NAME_RE,
	CSS_NAME_START_CLASS,
	isIdentifier,
	nameEnd,
} from "../../src/css/names.js";
import { readPreamble } from "../../src/directives/font-family.js";
import { DISCARD } from "../../src/report.js";
import { VARIABLE_REF_RE } from "../../src/theme/tokens/token-refs.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

describe("where a name ends", () => {
	it.each([
		["color x", 5],
		["-x", 2],
		["--x", 3],
		["ふわっ(1)", 3],
		// An escape is the name's, whatever it escapes.
		[String.raw`a\(b(1)`, 4],
		// A name does not start with a digit, or with a `-` before one.
		["2x", -1],
		["-2x", -1],
		["(x", -1],
	] as const)("%j: %i", (text, end) => {
		expect(nameEnd(text, 0)).toBe(end);
	});

	it("tells text that is one identifier, a backslash at its end being no escape", () => {
		expect(["a", "-a", "--", "café", "a\\ b"].map(isIdentifier)).toEqual([
			true,
			true,
			true,
			true,
			true,
		]);
		expect(["", "2a", "a b", "a\\"].map(isIdentifier)).toEqual([false, false, false, false]);
	});
});

describe("the name pattern", () => {
	it("takes letters, marks and digits past ASCII, and no punctuation or symbol", () => {
		expect(["café", "ふわっ", "a-b_c", "Ярлык"].map((name) => CSS_NAME_RE.test(name))).toEqual([
			true,
			true,
			true,
			true,
		]);
		// A Japanese full stop is a name character to CSS; matched by category, a
		// sentence still splits into words.
		expect(["🌀", "a.b", "、", ""].map((name) => CSS_NAME_RE.test(name))).toEqual([
			false,
			false,
			false,
			false,
		]);
	});

	it("opens a name with `_`, a letter or a mark, and not with a digit or a `-`", () => {
		const opens = new RegExp(`^${CSS_NAME_START_CLASS}$`, "u");
		expect(["_", "é", "a", "1", "-"].map((c) => opens.test(c))).toEqual([
			true,
			true,
			true,
			false,
			false,
		]);
	});

	it("keeps a custom ident to ASCII, starting with a letter", () => {
		expect(["sidebar", "a-1_b", "1a", "a;b", "é"].map((n) => CSS_CUSTOM_IDENT_RE.test(n))).toEqual([
			true,
			true,
			false,
			false,
			false,
		]);
	});
});

describe("a name past ASCII, at each reader that splices the name class", () => {
	/** RI-1109's words for a generative name, the name itself set aside. */
	const generative = (name: string) =>
		withCode(readTheme(`@color { ${name}: 0.2 20; duo: ${name} / ${name}; }`), "RI-1109").map(
			(warning) => warning.replaceAll(name, "<name>"),
		);
	const ascii = generative("brand");

	it("raises RI-1109 for an ASCII generative name", () => {
		expect(ascii.length).toBeGreaterThan(0);
	});

	// A theme variable's reference, a `@font` family naming one, a `@shadow`
	// alias, and RI-1109 for a generative `@color` name.
	it.each(["brand", "café", "ふわっ"])("%s: each reader's answer", (name) => {
		expect({
			reference: [...`var(--${name})`.matchAll(VARIABLE_REF_RE)].map((m) => m[1]),
			family: readPreamble(`var(--font-${name})`, undefined, "sans", DISCARD).kind,
			alias: themeOf(`@shadow { ${name}: 0 1px 2px red; soft: shadow-${name}; }`).shadows.soft,
			generative: generative(name),
		}).toEqual({
			reference: [name],
			family: "reference",
			alias: `var(--shadow-${name})`,
			generative: ascii,
		});
	});

	it("reports a `@shadow` alias to a name nothing declares, by that name", () => {
		const missing = readTheme("@shadow { soft: shadow-crème; }");
		expect(missing.codes).toEqual(["RI-1123"]);
		expect(withCode(missing, "RI-1123")).toEqual([expect.stringContaining('"crème"')]);
	});

	it("ends a reference's name where CSS whitespace does, and keeps a no-break space in it", () => {
		const read = (css: string) => [...css.matchAll(VARIABLE_REF_RE)].map((m) => m[1]);
		expect(read("var(--a) var(--ふわっ, 0) var(--b\n) var(--c\u00a0)")).toEqual([
			"a",
			"ふわっ",
			"b",
		]);
	});

	it("reads a `@font` family as a reference only when the whole of it is one", () => {
		// What a slot's family reads as, before the slot is built from it.
		const kind = (family: string) => readPreamble(family, undefined, "sans", DISCARD).kind;
		expect(kind("VAR(--Font-X, serif)")).toBe("reference");
		expect(kind("env(--brand-font, sans-serif)")).toBe("reference");
		// Still a trust boundary: nothing that could leave the declaration.
		expect(kind("var(--x;})")).not.toBe("reference");
		expect(kind("var(--x, a}b)")).not.toBe("reference");
	});
});

/**
 * A hex escape is a `\`, up to six hex digits and the one whitespace that ends
 * them (escapeEnd, src/css/escape.ts), and a name runs on through all of it: the
 * space inside `\31 23` is the escape's, not the end of the name.
 */
describe("where a name ends, inside a hex escape", () => {
	it.each([
		[String.raw`\31 23 x`, 6],
		// A hex escape needs no space before a non-hex character.
		[String.raw`\31x y`, 4],
	] as const)("%j: %i", (text, end) => {
		expect(nameEnd(text, 0)).toBe(end);
	});

	it("tells `\\31 23` is one identifier", () => {
		expect(isIdentifier(String.raw`\31 23`)).toBe(true);
	});

	it("tells a name its hex escape ends is one identifier", () => {
		expect([String.raw`\31`, String.raw`a\31`].map(isIdentifier)).toEqual([true, true]);
	});
});
