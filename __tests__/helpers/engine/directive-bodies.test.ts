import { describe, expect, it } from "vitest";
import { nestedSlot, parseColorBody, parseFontBody, readKeyValues } from "./directive-bodies.js";
import { slotOf } from "./fonts.js";

describe("parseFontBody", () => {
	it("reads each slot as the arm the parser built, with what the body reported", () => {
		const { slots, codes } = parseFontBody("sans { family: Inter; from: google; }\nmono: system;");
		expect(slots.map(({ kind }) => kind)).toEqual(["google", "system"]);
		expect(slotOf(slots[0], "google").family).toBe("Inter");
		expect(codes).toEqual([]);
	});

	it("reports and drops a removal, as the resolver does", () => {
		expect(parseFontBody("sans: initial;").slots).toEqual([]);
		expect(parseFontBody("sans: initial;").codes).toHaveLength(1);
	});
});

describe("nestedSlot", () => {
	it("reads one slot as the arm it names", () => {
		const { slot, codes } = nestedSlot("Inter from google", "weight: 100 900;", "google");
		expect(slot.face.weight?.text).toBe("100 900");
		expect(codes).toEqual([]);
	});

	it("fails on the kind, named, for a slot of another arm", () => {
		expect(() => nestedSlot("Inter from google", "", "local")).toThrow(/the slot's kind/);
	});
});

describe("a body read as the resolver reads it", () => {
	it("takes a removal out of a body whose row takes removals", () => {
		expect(readKeyValues("slate: initial; brand: 0.18 330;")).toMatchObject({
			entries: [["brand", "0.18 330"]],
			removals: [{ key: "slate", written: "slate" }],
			codes: [],
		});
	});

	it("finishes a colour body against its own palette", () => {
		const { colors, codes } = parseColorBody("brand: 0.18 330;\nink: brand;");
		expect(Object.keys(colors)).toEqual(["brand", "ink"]);
		expect(codes).toEqual([]);
	});
});
