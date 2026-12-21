/**
 * The font model's readings of a slot and a face (src/fonts/model.ts): the
 * system stack a slot falls back on, the variables a slot writes, and the
 * defaults a face left unset is read with.
 */

import { describe, expect, it } from "vitest";
import {
	asksForItalics,
	faceStyle,
	faceStyleText,
	faceWeight,
	keywordStyle,
	slotVariables,
	systemStack,
} from "../../src/fonts/model.js";
import { parseFontBody } from "../helpers/engine/directive-bodies.js";
import { googleFace, googleSlot, slotOf, stackSlot, systemSlot } from "../helpers/engine/fonts.js";

describe("systemStack", () => {
	it.each([
		["sans", ["ui-sans-serif", "system-ui", "Apple Color Emoji"]],
		["serif", ["ui-serif", "Apple Color Emoji", "Noto Color Emoji"]],
		["mono", ["ui-monospace", "monospace", "Apple Color Emoji", "Noto Color Emoji"]],
	] as const)("%s holds its system families and the emoji fonts", (slot, families) => {
		for (const family of families) expect(systemStack(slot)).toContain(family);
	});

	it("is, for sans, this stack: the one literal statement of a system stack, which other suites interpolate", () => {
		expect(systemStack("sans")).toBe(
			'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
		);
	});

	it("is the sans stack for a slot that is not built in", () => {
		expect(systemStack("display")).toBe(systemStack("sans"));
	});
});

describe("the variables a slot writes", () => {
	it("is the stack alone for a system slot, a built-in one @font leaves alone included", () => {
		expect(slotVariables(systemSlot("serif"))).toEqual([
			{ role: "family", key: "serif", name: "--font-serif", value: null },
		]);
	});

	it("adds each setting @font gives the slot, under the names and keys the slot gives them", () => {
		expect(
			slotVariables(googleSlot({ slot: "display", features: '"ss01"', variation: '"wght" 450' })),
		).toEqual([
			{ role: "family", key: "display", name: "--font-display", value: null },
			{
				role: "features",
				key: "display--features",
				name: "--font-display--features",
				value: '"ss01"',
			},
			{
				role: "variations",
				key: "display--variations",
				name: "--font-display--variations",
				value: '"wght" 450',
			},
		]);
		expect(slotVariables(stackSlot({ slot: "body", variation: '"wght" 450' }))).toEqual([
			{ role: "family", key: "body", name: "--font-body", value: null },
			{
				role: "variations",
				key: "body--variations",
				name: "--font-body--variations",
				value: '"wght" 450',
			},
		]);
	});
});

describe("a face's weight and style", () => {
	it("are left to the source's defaults when unset, and filled where they are read", () => {
		// A weight on a face is always one the author wrote, which is what lets
		// the Google metadata narrow the defaults and never the author's choice.
		// Read as `@font` reads it, not built by the kit, so what is asserted is
		// the reader's default rather than the kit's.
		const { slots, codes } = parseFontBody(
			'sans { family: "Brand"; face { src: url("/fonts/a.woff2"); } }',
		);
		expect(codes).toEqual([]);
		const [face] = slotOf(slots[0], "local").faces;
		expect(face.weight).toBeUndefined();
		expect(face.style).toBeUndefined();
		expect(faceWeight(face)).toEqual({ text: "400", spans: [{ min: 400, max: 400 }] });
		expect(faceStyle(face)).toEqual(keywordStyle("normal"));
		expect(face.display).toBe("swap");
	});

	it("default to the full variable range and both styles on a google face", () => {
		const face = googleFace();
		expect(faceWeight(face)).toEqual({ text: "100 900", spans: [{ min: 100, max: 900 }] });
		expect(faceStyle(face)).toEqual({ kind: "keywords", words: ["normal", "italic"] });
		expect(asksForItalics(faceStyle(face))).toBe(true);
	});

	it("are the source's defaults on a Google slot as `@font` reads it", () => {
		// Reading a slot reads no metadata, so a slot read before the fetch has
		// finished and one read after it are the same slot; narrowing the
		// defaults is the resolver's step (google-load.test.ts).
		const { slots, codes } = parseFontBody('sans { family: "Roboto"; from: google; }');
		expect(codes).toEqual([]);
		const { face } = slotOf(slots[0], "google");
		expect(faceWeight(face).text).toBe("100 900");
		expect(faceStyleText(faceStyle(face))).toBe("normal italic");
	});
});
