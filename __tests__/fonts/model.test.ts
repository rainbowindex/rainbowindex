/**
 * The font model's readings of a slot and a face (src/fonts/model.ts): the
 * variables a slot writes, and the defaults a face left unset is read with.
 * The grammar a face's descriptors are read from is face-grammar.test.ts'.
 */

import { describe, expect, it } from "vitest";
import {
	asksForItalics,
	faceStyle,
	faceStyleText,
	faceWeight,
	keywordStyle,
	slotVariables,
} from "../../src/fonts/model.js";
import { readFontSlots } from "../helpers/directive-bodies.js";
import { googleFace, googleSlot, stackSlot, systemSlot } from "../helpers/fonts.js";

describe("the variables a slot writes", () => {
	it("is the stack alone for a system slot, a built-in one @font leaves alone included", () => {
		expect(slotVariables(systemSlot("serif"))).toEqual([
			{ role: "family", name: "--font-serif", value: null },
		]);
	});

	it("adds each setting @font gives the slot, under the names fontSlotVariables gives them", () => {
		expect(
			slotVariables(googleSlot({ slot: "display", features: '"ss01"', variation: '"wght" 450' })),
		).toEqual([
			{ role: "family", name: "--font-display", value: null },
			{ role: "features", name: "--font-display--features", value: '"ss01"' },
			{ role: "variations", name: "--font-display--variations", value: '"wght" 450' },
		]);
		expect(slotVariables(stackSlot({ slot: "body", variation: '"wght" 450' }))).toEqual([
			{ role: "family", name: "--font-body", value: null },
			{ role: "variations", name: "--font-body--variations", value: '"wght" 450' },
		]);
	});
});

describe("a face's weight and style", () => {
	it("are left to the source's defaults when unset, and filled where they are read", () => {
		// A weight on a face is always one the author wrote, which is what lets
		// the Google metadata narrow the defaults and never the author's choice.
		// Read as `@font` reads it, not built by the kit, so what is asserted is
		// the reader's default rather than the kit's.
		const [slot] = readFontSlots(
			'sans { family: "Brand"; face { src: url("/fonts/a.woff2"); } }',
		).slots;
		const [face] = slot.faces;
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

	// A face's own options are read once, as the slot's defaults are, before
	// the slot's kind is known: a Google, referenced or system slot drops its
	// faces, but an option no face takes is still reported, ahead of what the
	// kind then says about the faces (RI-1204 for Google).
	it("reports a face option no slot knows, in a Google slot as in a local one", () => {
		const face = 'face { src: url("/a.woff2"); bogus: 1; }';
		const local = readFontSlots(`sans { family: "Brand"; ${face} }`);
		const google = readFontSlots(`sans { family: "Roboto"; from: google; ${face} }`);
		const reference = readFontSlots(`sans { family: var(--brand); ${face} }`);
		const unknown = 'Unknown @font option "bogus" in slot "sans". The entry was ignored.';
		expect(local.codes).toEqual(["RI-1217"]);
		expect(local.warnings).toEqual([expect.stringContaining(unknown)]);
		expect(google.codes).toEqual(["RI-1217", "RI-1204"]);
		expect(google.warnings[0]).toContain(unknown);
		expect(reference.codes).toEqual(["RI-1217", "RI-1217"]);
		expect(reference.warnings[0]).toContain(unknown);
	});

	it("are the source's defaults on a Google slot as `@font` reads it", () => {
		// Reading a slot reads no metadata, so a slot read before the fetch has
		// finished and one read after it are the same slot; narrowing the
		// defaults is the resolver's step (google-load.test.ts).
		const [slot] = readFontSlots('sans { family: "Roboto"; from: google; }').slots;
		expect(slot.kind).toBe("google");
		expect(faceWeight(slot.face).text).toBe("100 900");
		expect(faceStyleText(faceStyle(slot.face))).toBe("normal italic");
	});
});
