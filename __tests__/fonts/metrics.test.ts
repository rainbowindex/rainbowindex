/**
 * The metrics a loaded slot's fallback face is sized by (src/fonts/metrics.ts),
 * by the arm of its `metrics:` config: the table's numbers for the family
 * against a fallback it knows (`auto`), the author's own (`manual`), or none.
 */

import { describe, expect, it } from "vitest";
import { slotMetrics } from "../../src/fonts/metrics.js";
import type { FontMetrics } from "../../src/fonts/model.js";
import { fileFace, googleSlot, localSlot } from "../helpers/engine/fonts.js";

/** Inter's numbers in the metrics table, matched against Arial, its category's default. */
const INTER_ON_ARIAL: FontMetrics = {
	fallback: "Arial",
	sizeAdjust: 107.1194,
	ascent: 90.4365,
	descent: 22.518,
	lineGap: 0,
};

/** The font the metrics `slot` finds are matched against. */
const matchedAgainst = (slot: Parameters<typeof slotMetrics>[0]) => {
	const found = slotMetrics(slot);
	return found.kind === "found" ? found.metrics.fallback : found.kind;
};

describe("auto", () => {
	it("matches the table's numbers for the family against its category's default", () => {
		expect(slotMetrics(googleSlot())).toEqual({ kind: "found", metrics: INTER_ON_ARIAL });
		expect(slotMetrics(localSlot({ faces: [fileFace("/fonts/inter.woff2")] }))).toEqual({
			kind: "found",
			metrics: INTER_ON_ARIAL,
		});
	});

	it("matches a mono family against the mono default, Courier New", () => {
		expect(
			matchedAgainst(googleSlot({ slot: "mono", family: "JetBrains Mono", fallback: [] })),
		).toBe("Courier New");
	});

	it("matches against the first fallback the table knows", () => {
		expect(matchedAgainst(googleSlot({ fallback: ["NotAFont", "Verdana"] }))).toBe("Verdana");
	});

	it("matches against a named font the table knows, and misses one it does not (RI-1220)", () => {
		expect(slotMetrics(googleSlot({ metrics: { kind: "auto", fallback: "Arial" } }))).toEqual({
			kind: "found",
			metrics: INTER_ON_ARIAL,
		});
		expect(
			slotMetrics(googleSlot({ metrics: { kind: "auto", fallback: "Comic Sans MS" } })),
		).toEqual({ kind: "missing", against: "Comic Sans MS", name: "Comic Sans MS" });
	});

	it("has nothing to find, and nothing to say, for a family the table does not know", () => {
		expect(slotMetrics(googleSlot({ family: "Totally Unknown Font" }))).toEqual({ kind: "none" });
	});

	it("reads no Object member as a row of the table, as the family or as the font it matches against", () => {
		// The table is an object literal: an inherited member read as a row would
		// throw inside the fallback arithmetic.
		for (const name of ["constructor", "__proto__"]) {
			expect(slotMetrics(googleSlot({ family: name })), name).toEqual({ kind: "none" });
			expect(slotMetrics(googleSlot({ metrics: { kind: "auto", fallback: name } })), name).toEqual({
				kind: "missing",
				against: name,
				name,
			});
		}
	});
});

describe("manual", () => {
	it("is the four percentages as given, against the named fallback", () => {
		const metrics = { fallback: "Verdana", sizeAdjust: 101.5, ascent: 91, descent: 21, lineGap: 1 };
		expect(slotMetrics(googleSlot({ metrics: { kind: "manual", ...metrics } }))).toEqual({
			kind: "found",
			metrics,
		});
	});

	it("names the slot's first fallback when the metrics name none", () => {
		const slot = googleSlot({
			fallback: ["Helvetica"],
			metrics: { kind: "manual", sizeAdjust: 100, ascent: 90, descent: 22, lineGap: 0 },
		});
		expect(matchedAgainst(slot)).toBe("Helvetica");
	});
});

describe("none", () => {
	it("finds no metrics", () => {
		expect(slotMetrics(googleSlot({ metrics: { kind: "none" } }))).toEqual({ kind: "none" });
	});
});
