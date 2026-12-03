import { describe, expect, it } from "vitest";
import { googleFace, googleSlot, slotOf } from "./fonts.js";
import { measuredFamilies } from "./theme-roles.js";

describe("slotOf", () => {
	it("is the slot, typed as the arm it is", () => {
		const slot = googleSlot({ family: "Inter", face: googleFace() });
		expect(slotOf(slot, "google").face).toEqual(googleFace());
	});

	it("fails on the kind, named, for a slot of another arm or none", () => {
		const slot = googleSlot({ family: "Inter", face: googleFace() });
		expect(() => slotOf(slot, "local")).toThrow(/the slot's kind/);
		expect(() => slotOf(undefined, "google")).toThrow(/the slot's kind/);
	});
});

describe("measuredFamilies", () => {
	it("answers the families a kind of measure names, the solids' inverted among them", () => {
		expect(measuredFamilies("solid")).toContain("inverted");
		expect(measuredFamilies("tone-tint")).not.toContain("inverted");
		expect(measuredFamilies("surface")).toEqual([]);
	});
});
