/**
 * The face grammar (src/fonts/face-grammar.ts): how `@font` reads a face's
 * weight, its style, its unicode-range and its source, each once, into what
 * the font model holds. The spans a weight covers, and that every reader of
 * them agrees, are face-weight.test.ts'.
 */

import { describe, expect, it } from "vitest";
import {
	EVERY_CHARACTER,
	faceDeclarationSource,
	faceSource,
	isPathOrURL,
	readFaceStyle,
	readFaceWeight,
	unicodeRangeKey,
} from "../../src/fonts/face-grammar.js";
import { asksForItalics, faceStyle, faceStyleText, keywordStyle } from "../../src/fonts/model.js";
import { readFontSlots } from "../helpers/directive-bodies.js";

describe("a face's weight, read once", () => {
	it("is the descriptor as written and the weights it covers", () => {
		expect(readFaceWeight("400, 700")).toEqual({
			text: "400, 700",
			spans: [
				{ min: 400, max: 400 },
				{ min: 700, max: 700 },
			],
		});
	});

	it("keeps a weight that holds a call as written, covering no span", () => {
		expect(readFaceWeight("--theme(--weight-book inline)")).toEqual({
			text: "--theme(--weight-book inline)",
			spans: [],
		});
	});

	it("is none for text that names no weight", () => {
		expect(readFaceWeight("heavy")).toBeNull();
		expect(readFaceWeight("")).toBeNull();
	});
});

describe("a face's style, read once", () => {
	it("names the keywords it holds, in the order written, and nothing by a substring", () => {
		expect(readFaceStyle("italic")).toEqual(keywordStyle("italic"));
		expect(readFaceStyle("italic  normal")).toEqual(keywordStyle("italic", "normal"));
		// A word that only contains `italic` is no request for italics.
		expect(readFaceStyle("italics")).toBeNull();
		expect(readFaceStyle("var(--italic-style)")).toEqual({
			kind: "descriptor",
			text: "var(--italic-style)",
		});
		expect(asksForItalics(readFaceStyle("var(--italic-style)") ?? keywordStyle("italic"))).toBe(
			false,
		);
	});

	it("reads `oblique` and its angles as one descriptor", () => {
		expect(readFaceStyle("oblique 0deg 14deg")).toEqual({
			kind: "descriptor",
			text: "oblique 0deg 14deg",
		});
	});

	it("takes a call for a descriptor as CSS reads one, and no text that only holds a `(`", () => {
		expect(readFaceStyle("VAR(--s)")).toEqual({ kind: "descriptor", text: "VAR(--s)" });
		// A call that never closes, or a group with no name, is no call.
		expect(readFaceStyle("var(--s")).toBeNull();
		expect(readFaceStyle("(italic)")).toBeNull();
	});

	it("keeps a local face's first keyword when it names two (RI-1203), whatever the order", () => {
		const { slots, codes } = readFontSlots(
			'sans { family: "Brand"; face { src: url("/b.woff2"); style: italic normal; } }',
		);
		expect(codes).toEqual(["RI-1203"]);
		expect(slots[0]).toMatchObject({ faces: [{ style: keywordStyle("italic") }] });
	});

	it("reads a oblique descriptor with its angles as one style, which RI-1203 lets stand", () => {
		const { slots, codes } = readFontSlots(
			'sans { family: "Brand"; face { src: url("/b.woff2"); style: oblique 0deg 14deg; } }',
		);
		expect(codes).toEqual([]);
		expect(faceStyleText(faceStyle(slots[0].faces[0]))).toBe("oblique 0deg 14deg");
	});

	it("refuses a style that names none (RI-1217), and the face keeps its default", () => {
		const { slots, codes, warnings } = readFontSlots(
			'sans { family: "Brand"; face { src: url("/b.woff2"); style: slanted; } }',
		);
		expect(codes).toEqual(["RI-1217"]);
		expect(warnings[0]).toContain('"slanted", which names no style');
		expect(slots[0].faces[0].style).toBeUndefined();
	});
});

describe("a face's unicode-range, as the key two faces' ranges compare by", () => {
	it("is one range however its code points are spelled", () => {
		expect(unicodeRangeKey("U+0-FF")).toBe("0-ff");
		expect(unicodeRangeKey("u+0000-00ff")).toBe("0-ff");
		expect(unicodeRangeKey("U+??")).toBe("0-ff");
	});

	it("is one range for a list in any order", () => {
		expect(unicodeRangeKey("U+0-FF, U+131")).toBe(unicodeRangeKey("U+131,U+0-FF"));
	});

	it("covers every character for a face with none, as the whole of Unicode written out does", () => {
		expect(unicodeRangeKey(undefined)).toBe(EVERY_CHARACTER);
		expect(unicodeRangeKey("U+0-10FFFF")).toBe(EVERY_CHARACTER);
	});

	it("keeps a part that names no code points as written", () => {
		expect(unicodeRangeKey("latin")).toBe("latin");
	});
});

describe("a face's source", () => {
	it("is a url()'s target, or the value with its quotes taken off", () => {
		expect(faceSource('url("/fonts/a.woff2")')).toBe("/fonts/a.woff2");
		expect(faceSource("url(https://cdn.example/a.woff2)")).toBe("https://cdn.example/a.woff2");
		expect(faceSource(" '/fonts/a.woff2' ")).toBe("/fonts/a.woff2");
	});

	it("is stated by a `face:` declaration only as a value CSS can read", () => {
		expect(faceDeclarationSource('url("/a.woff2")')).toBe("/a.woff2");
		expect(faceDeclarationSource('"/a.woff2"')).toBe("/a.woff2");
		expect(faceDeclarationSource("/a.woff2")).toBeNull();
	});

	it("loads when it is a path or a URL", () => {
		for (const src of ["/a.woff2", "./a.woff2", "../a.woff2", "https://cdn.example/a.woff2"]) {
			expect(isPathOrURL(src), src).toBe(true);
		}
		for (const src of ["a.woff2", "fonts/a.woff2", ""]) {
			expect(isPathOrURL(src), src).toBe(false);
		}
	});
});
