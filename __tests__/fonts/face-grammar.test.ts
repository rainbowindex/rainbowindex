/**
 * The face grammar (src/fonts/face-grammar.ts): how `@font` reads a face's
 * style, its unicode-range and its source, and a slot's metrics, each once,
 * into what the font model holds. A face's weight, which several readers
 * share, is face-weight.test.ts'.
 */

import { describe, expect, it } from "vitest";
import {
	EVERY_CHARACTER,
	faceDeclarationSource,
	faceSource,
	isPathOrURL,
	readFaceStyle,
	readMetrics,
	unicodeRangeKey,
} from "../../src/fonts/face-grammar.js";
import { asksForItalics, faceStyle, faceStyleText, keywordStyle } from "../../src/fonts/model.js";
import { parseFontBody } from "../helpers/engine/directive-bodies.js";
import { slotOf } from "../helpers/engine/fonts.js";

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

	/** The one face of a local slot whose face block holds `descriptors`, and what reading it reported. */
	function localFace(descriptors: string) {
		const { slots, codes, warnings } = parseFontBody(
			`sans { family: "Brand"; face { src: url("/b.woff2"); ${descriptors} } }`,
		);
		const [face] = slotOf(slots[0], "local").faces;
		return { face, codes, warnings };
	}

	it("keeps a local face's first keyword when it names two (RI-1203), whatever the order", () => {
		for (const [written, first] of [
			["italic normal", "italic"],
			["normal italic", "normal"],
		] as const) {
			const { face, codes } = localFace(`style: ${written};`);
			expect(codes, written).toEqual(["RI-1203"]);
			expect(face.style, written).toEqual(keywordStyle(first));
		}
	});

	it("reads a oblique descriptor with its angles as one style, which RI-1203 lets stand", () => {
		const { face, codes } = localFace("style: oblique 0deg 14deg;");
		expect(codes).toEqual([]);
		expect(faceStyleText(faceStyle(face))).toBe("oblique 0deg 14deg");
	});

	it("refuses a style that names none (RI-1217), and the face keeps its default", () => {
		const { face, codes, warnings } = localFace("style: slanted;");
		expect(codes).toEqual(["RI-1217"]);
		expect(warnings[0]).toContain('"slanted", which names no style');
		expect(face.style).toBeUndefined();
	});
});

describe("a slot's metrics", () => {
	it("is one arm of the config, a name with no number or four, or none", () => {
		expect(readMetrics("NONE")).toEqual({ kind: "none" });
		expect(readMetrics('"Segoe UI"')).toEqual({ kind: "auto", fallback: "Segoe UI" });
		expect(readMetrics(String.raw`'Bob\'s Font' 100 90 22 0`)).toEqual({
			kind: "manual",
			fallback: "Bob's Font",
			sizeAdjust: 100,
			ascent: 90,
			descent: 22,
			lineGap: 0,
		});
		expect(readMetrics("100 90 22 0")).toMatchObject({ kind: "manual", sizeAdjust: 100 });
	});

	it("is null for a value that is none of them", () => {
		for (const text of ['"Arial" 105 92', '""', "100 90 22 0 Arial"]) {
			expect(readMetrics(text), text).toBeNull();
		}
	});

	it("is what a slot's `metrics:` reads", () => {
		for (const text of ["none", '"Segoe UI"', '"Arial" 107.64 90.49 22.48 0']) {
			const { slots, codes } = parseFontBody(
				`sans { family: "Brand"; face { src: url("/b.woff2"); } metrics: ${text}; }`,
			);
			expect(codes, text).toEqual([]);
			expect(slotOf(slots[0], "local").metrics, text).toEqual(readMetrics(text));
		}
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

	it("skips a face whose source is neither a path nor a URL, with RI-1201", () => {
		// Distinct weights, so the two faces are not also duplicates of each other.
		const { slots, codes } = parseFontBody(
			'sans { family: "Satoshi"; face { src: url("fonts/a.woff2"); weight: 400; } face { src: url("/fonts/b.woff2"); weight: 700; } }',
		);
		expect(codes).toEqual(["RI-1201"]);
		expect(slotOf(slots[0], "local").faces.map((face) => face.source)).toEqual([
			{ kind: "file", url: "/fonts/b.woff2" },
		]);
	});
});
