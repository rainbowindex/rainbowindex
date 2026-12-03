/**
 * An `@font` slot's family (directives/font-family.ts): the system stack, a
 * family a provider loads, the fallbacks written before it, the keywords
 * `from`, `system` and `google`, and the trust boundary that every family,
 * every fallback and every option emitted as written passes.
 *
 * Each case reads one slot on its own (helpers/directive-bodies.ts), as the
 * resolver reads it.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/diagnostics.js";
import { nestedSlot, readFontSlots } from "../helpers/directive-bodies.js";

describe("an @font slot", () => {
	it("holds the system stack", () => {
		expect(nestedSlot("system")).toMatchObject({
			slot: { kind: "system", slot: "sans" },
			codes: [],
		});
	});

	it("loads a family from a provider", () => {
		const { slot, codes } = nestedSlot('"Inter" from google');
		expect(codes).toEqual([]);
		expect(slot).toMatchObject({ slot: "sans", family: "Inter", kind: "google" });
		expect(slot.face.source).toEqual({ kind: "google" });
	});

	it("reads fallbacks written before a provider", () => {
		const { slot, codes } = nestedSlot(
			'"Inter", ui-sans-serif, sans-serif from google',
			"weight: 400 700;",
		);
		expect(codes).toEqual([]);
		expect(slot).toMatchObject({
			kind: "google",
			family: "Inter",
			fallback: ["ui-sans-serif", "sans-serif"],
		});
		expect(slot.face.weight?.text).toBe("400 700");
	});

	it("is a stack the OS loads when it names no source", () => {
		const { slot, codes } = nestedSlot('"Inter", ui-sans-serif, sans-serif');
		expect(codes).toEqual([]);
		expect(slot).toMatchObject({
			kind: "manual",
			family: "Inter",
			fallback: ["ui-sans-serif", "sans-serif"],
		});
	});
});

describe("an @font slot's keywords", () => {
	// `from`, `system` and `google` are keywords, read in any case as CSS reads
	// one: `from: Google` used to say it "isn't a source".
	it.each([
		['"Inter"; from: Google;', { kind: "google", family: "Inter" }],
		['"Inter" FROM google;', { kind: "google", family: "Inter" }],
		["SYSTEM;", { kind: "system" }],
	])("reads family: %s", (declarations, slot) => {
		const read = readFontSlots(`sans { family: ${declarations} }`);
		expect(read.codes).toEqual([]);
		expect(read.slots[0]).toMatchObject(slot);
	});
});

describe("an @font slot's declarations", () => {
	it("reports a `from <path>` source (RI-1217) and reads the slot as a stack", () => {
		// The pre-0.5 spelling: a local file is a face entry. The source is
		// ignored, not guessed at.
		const { slot, warnings, codes } = nestedSlot('"Satoshi" from "/fonts/satoshi.woff2"');
		expect(slot).toMatchObject({ family: "Satoshi", kind: "manual" });
		expect(codes).toEqual(["RI-1217"]);
		expect(withCode(warnings, "RI-1217")).toEqual([
			expect.stringContaining('@font slot "sans" loads from "/fonts/satoshi.woff2"'),
		]);
	});

	it("reads a `from` inside the family's call as the family's, not as its source", () => {
		// The source is the last top-level word `from`. One inside a `var()`
		// fallback cut the reference in two: "loads from \"Thing)\"" (RI-1217),
		// and the family sanitized to `var--f Some`.
		const { slot, codes } = nestedSlot("var(--f, Some from Thing)");
		expect(codes).toEqual([]);
		expect(slot).toMatchObject({ kind: "reference", family: "var(--f, Some from Thing)" });
	});

	it("reads a quoted `var()` as a family name, which the trust boundary reduces (RI-1217)", () => {
		// A string is a name in CSS: `"var(--x)"` names a font called var(--x),
		// and a reference is written bare.
		const { slot, codes } = nestedSlot('"var(--x)", serif');
		expect(codes).toEqual(["RI-1217"]);
		expect(slot).toMatchObject({ kind: "manual", family: "var--x", fallback: ["serif"] });
	});

	it("says a reduced family is reduced before what its body says (RI-1217)", () => {
		const { warnings } = nestedSlot('"My Font!!"', "weight: heavy;");
		expect(warnings).toHaveLength(2);
		expect(warnings[0]).toContain('"My Font!!"');
		expect(warnings[1]).toContain("heavy");
	});

	it("reports a family that is nothing a family name can hold (RI-1217)", () => {
		const { slot, warnings, codes } = nestedSlot('"!!!"', "weight: 400;");
		expect(slot.family).toBe("");
		expect(codes).toEqual(["RI-1217"]);
		expect(withCode(warnings, "RI-1217")).toEqual([expect.stringContaining("no font family")]);
	});

	it("drops a features value that would break out of its declaration (RI-1217)", () => {
		// An unbalanced quote is the one way a `}` survives brace pairing into a
		// value: the string runs to its line's end, `}` and all.
		const { slot, codes } = nestedSlot('"Inter" from google', 'features: "cv11; } :root{--x:y}\n');
		expect(slot.features).toBeNull();
		expect(codes).toEqual(["RI-1217"]);
	});

	it("drops an unsafe unicode-range value (RI-1217)", () => {
		const { slot, codes } = nestedSlot(
			'"Satoshi"',
			'face: url("/f.woff2"); unicode-range: "U+0-FF} .evil{color:red; }\n',
		);
		expect(slot.faces[0].unicodeRange).toBeUndefined();
		expect(codes).toEqual(["RI-1217"]);
	});

	it("passes a fallback through the family trust boundary", () => {
		const { slot } = nestedSlot('"Inter", "foo;} .evil { color: red } " from google');
		expect(slot.kind).toBe("google");
		for (const fallback of slot.fallback) expect(fallback).not.toMatch(/[;{}]/);
	});
});
