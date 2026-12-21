/**
 * The character codes (src/chars.ts) the readers compare against: each is the
 * code of the character it is named for. And the module's two walks over a
 * run of characters a predicate skips, forwards and back.
 */

import { describe, expect, it } from "vitest";
import * as chars from "../../src/chars.js";
import { isCSSWhitespace, skipWhile, skipWhileBack } from "../../src/chars.js";

/** Each exported code, as the character its name says. */
const NAMED: Readonly<Record<string, string>> = {
	CC_NUL: "\u0000",
	CC_TAB: "\t",
	CC_NEWLINE: "\n",
	CC_RETURN: "\r",
	CC_SPACE: " ",
	CC_BANG: "!",
	CC_QUOTE_DOUBLE: '"',
	CC_HASH: "#",
	CC_DOLLAR: "$",
	CC_PERCENT: "%",
	CC_AMPERSAND: "&",
	CC_QUOTE_SINGLE: "'",
	CC_PAREN_OPEN: "(",
	CC_PAREN_CLOSE: ")",
	CC_STAR: "*",
	CC_PLUS: "+",
	CC_COMMA: ",",
	CC_HYPHEN: "-",
	CC_DOT: ".",
	CC_SLASH: "/",
	CC_COLON: ":",
	CC_SEMICOLON: ";",
	CC_LESS_THAN: "<",
	CC_EQUALS: "=",
	CC_GREATER_THAN: ">",
	CC_QUESTION: "?",
	CC_AT: "@",
	CC_UPPER_E: "E",
	CC_BRACKET_OPEN: "[",
	CC_BACKSLASH: "\\",
	CC_BRACKET_CLOSE: "]",
	CC_UNDERSCORE: "_",
	CC_BACKTICK: "`",
	CC_LOWER_E: "e",
	CC_BRACE_OPEN: "{",
	CC_BRACE_CLOSE: "}",
	CC_TILDE: "~",
	CC_ASCII_MAX: "\u007f",
};

it("names the code of the character each constant is named for", () => {
	const exported = Object.entries(chars).filter(([name]) => name.startsWith("CC_"));
	const expected = Object.entries(NAMED).map(([name, char]) => [name, char.charCodeAt(0)]);
	expect(Object.fromEntries(exported)).toEqual(Object.fromEntries(expected));
});

describe("skipping a run", () => {
	it("skips forwards to the first character the predicate refuses, or to the end", () => {
		expect(skipWhile("  \ta", 0, isCSSWhitespace)).toBe(3);
		expect(skipWhile("a  ", 1, isCSSWhitespace)).toBe(3);
	});

	it("skips backwards to the last character the predicate refuses, never reading the floor", () => {
		expect(skipWhileBack("a \t ", 3, isCSSWhitespace)).toBe(0);
		expect(skipWhileBack("  \t", 2, isCSSWhitespace)).toBe(-1);
		// `=` at the floor is not read, so the walk stops above it.
		expect(skipWhileBack("=  ", 2, isCSSWhitespace, 0)).toBe(0);
		expect(skipWhileBack("x=  ", 3, isCSSWhitespace, 0)).toBe(1);
	});
});
