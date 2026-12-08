/**
 * A face's `weight`, read one way by every reader (`readFaceWeight`,
 * src/fonts/face-grammar.ts): the Google URL, the weight check behind RI-1504, and
 * that check's message. A URL builder with a rule of its own — a comma, else
 * the first space — turns spellings the weight check reads into URLs Google
 * refuses.
 */

import { describe, expect, it } from "vitest";
import { readFaceWeight } from "../../src/fonts/face-grammar.js";
import { describeSlotWeights, weightIsLoaded } from "../../src/fonts/weights.js";
import { fileFace, googleFace, googleUrlOf, localSlot } from "../helpers/fonts.js";
import { resolveClass } from "../helpers/resolve.js";
import { readTheme } from "../helpers/theme.js";

const google = (weight: string) => googleFace({ weight, style: "normal" });

const local = (weight: string) =>
	localSlot({ family: "Satoshi", faces: [fileFace("/fonts/s.woff2", { weight })] });

/** The weights a face's `weight` covers, as `@font` reads it; undefined when it names no weight. */
const spansOf = (weight: string) => readFaceWeight(weight)?.spans;

/** The URL of an upright Inter face's Google stylesheet, its weight written `weight`. */
const urlOf = (weight: string): string => googleUrlOf(google(weight));

/** The URL {@link urlOf} writes for a `wght` axis of `values`. */
const interUrl = (values: string): string =>
	`https://fonts.googleapis.com/css2?family=Inter:wght@${values}&display=swap`;

describe("the weights a face's weight covers", () => {
	it("keeps the descriptor as written beside the weights it covers", () => {
		expect(readFaceWeight("400, 700")).toEqual({
			text: "400, 700",
			spans: [
				{ min: 400, max: 400 },
				{ min: 700, max: 700 },
			],
		});
		expect(readFaceWeight("--theme(--weight-book inline)")).toEqual({
			text: "--theme(--weight-book inline)",
			spans: [],
		});
	});

	it("reads a range either way round, a list, and one weight", () => {
		expect(spansOf("300 900")).toEqual([{ min: 300, max: 900 }]);
		expect(spansOf("900 300")).toEqual([{ min: 300, max: 900 }]);
		expect(spansOf("400, 700")).toEqual([
			{ min: 400, max: 400 },
			{ min: 700, max: 700 },
		]);
		expect(spansOf("400")).toEqual([{ min: 400, max: 400 }]);
	});

	it("reads `normal` and `bold` as CSS does, and skips what names no weight", () => {
		expect(spansOf("bold")).toEqual([{ min: 700, max: 700 }]);
		expect(spansOf("normal bold")).toEqual([{ min: 400, max: 700 }]);
		expect(spansOf("400,700,")).toEqual([
			{ min: 400, max: 400 },
			{ min: 700, max: 700 },
		]);
		expect(readFaceWeight("heavy")).toBeNull();
		expect(readFaceWeight("")).toBeNull();
	});

	it("reads no span from a weight that holds a call, wherever it stands", () => {
		// What a call names is the browser's to know. Split on every comma and
		// space, `400 var(--w)` read as the one weight 400, so the weight check
		// held the face to it; a comma inside the call is the call's own.
		for (const weight of ["400 var(--w)", "var(--a, 300) 700", "400, var(--w)", "VAR(--w)"]) {
			expect(spansOf(weight), weight).toEqual([]);
		}
		// A call that never closes is no call, and names no weight either.
		expect(readFaceWeight("var(--w")).toBeNull();
	});
});

describe("the Google URL reads the weight as the weight check does", () => {
	it("writes the spellings every reader agreed on as it always has", () => {
		expect(urlOf("100 900")).toBe(interUrl("100..900"));
		expect(urlOf("400,700")).toBe(interUrl("400;700"));
		expect(urlOf("400, 700")).toBe(interUrl("400;700"));
		expect(urlOf("400")).toBe(interUrl("400"));
	});

	it("writes a range spaced twice, or written high to low, as the range", () => {
		// Replacing the first space alone gives `100.. 900` and `900..100`.
		expect(urlOf("100  900")).toBe(interUrl("100..900"));
		expect(urlOf("900 100")).toBe(interUrl("100..900"));
	});

	it("writes a keyword as its number, and drops an empty part of a list", () => {
		// Not `wght@bold` or `wght@400;700;`, which Google refuses.
		expect(urlOf("bold")).toBe(interUrl("700"));
		expect(urlOf("400,700,")).toBe(interUrl("400;700"));
	});
});

describe("the weight check", () => {
	it("reads `bold` on a local face as the 700 the browser loads", () => {
		// Read as no weight, the face covers nothing and `font-bold` warns RI-1504 against it.
		expect(weightIsLoaded(700, [local("bold")])).toBe(true);
		expect(weightIsLoaded(400, [local("bold")])).toBe(false);
		expect(describeSlotWeights(local("bold"))).toBe("700");
	});

	it("fails open on a face weighted by a call, which covers no weight it can read", () => {
		// Such a face covered nothing and still counted as checked, so every
		// numeric `font-<n>` reported RI-1504 against an empty "Available:" list.
		// What a call names is the browser's to know, as a variable's family is.
		for (const weight of ["var(--w)", "--theme(--weight-bold inline)", "400 var(--w)"]) {
			expect(weightIsLoaded(700, [local(weight)]), weight).toBe(true);
			expect(weightIsLoaded(150, [local(weight), local("400")]), weight).toBe(true);
		}
		expect(weightIsLoaded(700, [local("400")])).toBe(false);
	});

	it("reports no weight against a face weighted by a call, in a build (RI-1504)", () => {
		const { theme, codes } = readTheme(
			'@font { sans { family: "Brand"; face { src: url("/b.woff2"); weight: var(--w); } } }',
		);
		expect(codes).toEqual([]);
		expect(resolveClass("font-700", theme)).toMatchObject({
			decls: { "font-weight": "700" },
			codes: [],
		});
	});

	it("describes ranges and lists as the message writes them", () => {
		expect(describeSlotWeights(local("300 900"))).toBe("300 to 900");
		expect(describeSlotWeights(local("400, 700"))).toBe("400, 700");
	});
});
