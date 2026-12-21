/**
 * CSS escapes, both ways, in one module (css/escape.ts): an identifier and a
 * string read back into the characters they stand for, a string written so it
 * cannot leave its quotes, and a class name written as a selector. The
 * `@import` reader, the directive key reader, the font emitter and every rule's
 * selector go through here.
 */

import { describe, expect, it } from "vitest";
import {
	quoteCSSString,
	escapeEnd,
	escapeIdent,
	escapeSelector,
	unescapeIdent,
	unescapeString,
} from "../../src/css/escape.js";
import { readTheme } from "../helpers/engine/theme.js";

const REPLACEMENT = String.fromCharCode(0xfffd);

describe("unescapeIdent", () => {
	it("reads a hex escape with its one optional whitespace, and any other escaped character", () => {
		expect(unescapeIdent(String.raw`\32 xl`)).toBe("2xl");
		expect(unescapeIdent(String.raw`\32xl`)).toBe("2xl");
		expect(unescapeIdent("\\32\r\nxl")).toBe("2xl");
		expect(unescapeIdent(String.raw`a\.b\:c`)).toBe("a.b:c");
		expect(unescapeIdent("plain")).toBe("plain");
	});

	it("ends a hex run at the first non-hex character, so the delimiter is needed only before a hex digit", () => {
		// The space after `\33` is a delimiter, not content: `\33 xl` is three characters.
		expect(unescapeIdent(String.raw`\33 xl`)).toBe("3xl");
		expect(unescapeIdent(String.raw`\32 abc`)).toBe("2abc");
		expect(unescapeIdent(String.raw`a\-b`)).toBe("a-b");
	});

	it("reads zero, a surrogate and a number past the last code point as U+FFFD instead of throwing", () => {
		expect(unescapeIdent(String.raw`\110000`)).toBe(REPLACEMENT);
		expect(unescapeIdent(String.raw`\FFFFFF x`)).toBe(`${REPLACEMENT}x`);
		expect(unescapeIdent(String.raw`\0`)).toBe(REPLACEMENT);
		expect(unescapeIdent(String.raw`\D800`)).toBe(REPLACEMENT);
		expect(unescapeIdent(String.raw`\1F600`)).toBe(String.fromCodePoint(0x1f600));
	});

	it("leaves a key whose escape names no character to the name check, not to a crash", () => {
		const { theme, codes } = readTheme(String.raw`@breakpoint { \110000: 1px; \32 xl: 2px; }`);
		expect(theme.breakpoints).toEqual({ "2xl": "2px" });
		expect(codes).toEqual(["RI-1035"]);
	});
});

describe("escapeIdent", () => {
	it.each([
		["2xl", "\\32 xl"],
		["7xl", "\\37 xl"],
		["-2x", "-\\32 x"],
		["xl", "xl"],
		["DEFAULT", "DEFAULT"],
		["--DEFAULT", "--DEFAULT"],
	])("writes %j as %j, a name a formatter parses", (name, escaped) => {
		expect(escapeIdent(name)).toBe(escaped);
		expect(unescapeIdent(escapeIdent(name))).toBe(name);
	});
});

describe("escapeEnd", () => {
	it.each([
		// A hex escape: 1–6 digits, then the one CSS whitespace that may end them.
		[String.raw`\32 xl`, 4],
		[String.raw`\32xl`, 3],
		["\\32\txl", 4],
		["\\32\fxl", 4],
		// A CRLF is one whitespace, so it ends the escape whole.
		["\\32\r\nxl", 5],
		// Six digits at most: the seventh is text.
		[String.raw`\1234567`, 7],
		// A vertical tab and a no-break space are no CSS whitespace.
		["\\32\vxl", 3],
		["\\32\u00a0xl", 3],
		// Any other character is the escape's text, a line break included.
		[String.raw`\]a`, 2],
		["\\\nb", 2],
		// A backslash that ends the text is the escape alone.
		["\\", 1],
	])("%j ends at %i", (text, end) => {
		expect(escapeEnd(text, 0)).toBe(end);
	});

	it("reads from the backslash it is given", () => {
		expect(escapeEnd(String.raw`ab\5d c`, 2)).toBe(6);
	});
});

describe("unescapeString", () => {
	it("reads hex escapes, escaped characters, and a line continuation", () => {
		expect(unescapeString(String.raw`a\"b`)).toBe('a"b');
		expect(unescapeString(String.raw`\41 .css`)).toBe("A.css");
		expect(unescapeString("a\\\nb")).toBe("ab");
		expect(unescapeString("a\\\r\nb")).toBe("ab");
	});
});

describe("quoteCSSString", () => {
	/** The string's contents, between the quotes it is written in. */
	const inner = (text: string): string => {
		const quoted = quoteCSSString(text);
		expect(quoted.startsWith('"') && quoted.endsWith('"')).toBe(true);
		return quoted.slice(1, -1);
	};

	it("writes nothing that could end the string or the declaration", () => {
		expect(inner('Font "X"')).toBe(String.raw`Font \"X\"`);
		expect(inner(String.raw`a\b`)).toBe(String.raw`a\\b`);
		expect(inner("a\nb\rc\0d")).toBe(String.raw`a\a b\d c\0 d`);
		expect(quoteCSSString("Inter")).toBe('"Inter"');
	});

	it("reads back as written", () => {
		for (const text of ['Font "X"', String.raw`a\b`, "a\nb\rc", "a\nbad", "a\rbad"]) {
			expect(unescapeString(inner(text))).toBe(text);
		}
	});

	it("ends a NUL's hex escape, so a hex digit after one is its own character", () => {
		expect(unescapeString(inner("\0abc"))).toBe(`${REPLACEMENT}abc`);
	});
});

/** `escapeSelector` writes a class name as CSS.escape() would, in one pass. */
describe("escapeSelector", () => {
	it.each([";", "<", "?", "`"])("escapes the selector metacharacter %s", (ch) => {
		expect(escapeSelector(`a${ch}b`)).toBe(`a\\${ch}b`);
	});

	it("hex-escapes a control character, with a terminating space", () => {
		expect(escapeSelector("a\u0001b")).toBe("a\\1 b");
		expect(escapeSelector("a\u000Bb")).toBe("a\\b b");
		expect(escapeSelector("a\u001Fb")).toBe("a\\1f b");
		expect(escapeSelector("a\u007Fb")).toBe("a\\7f b");
	});

	it("escapes the punctuation and whitespace a class name can hold with a backslash", () => {
		for (const ch of "\\[]:/.@!#(),+%>~*=^$|'\"{}&") {
			expect(escapeSelector(`a${ch}b`), ch).toBe(`a\\${ch}b`);
		}
		for (const ws of ["\t", "\n", "\f", "\r", " "]) {
			expect(escapeSelector(`a${ws}b`), JSON.stringify(ws)).toBe(`a\\${ws}b`);
		}
	});

	it("writes NUL as U+FFFD", () => {
		expect(escapeSelector("a\0b")).toBe("a\uFFFDb");
	});

	it.each([
		["2xl", "\\32 xl"],
		["-2xl", "-\\32 xl"],
		["w2", "w2"],
		["--2", "--2"],
	])("hex-escapes a digit only where it would open the name: %s", (name, escaped) => {
		expect(escapeSelector(name)).toBe(escaped);
	});

	it.each(["café", "icon-😀", "inline-flex_2"])(
		"writes %s as it is: nothing in it needs escaping",
		(name) => {
			expect(escapeSelector(name)).toBe(name);
		},
	);
});
