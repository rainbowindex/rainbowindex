import { describe, expect, it } from "vitest";
import { compositeOver, wcagContrast } from "./wcag.js";

describe("compositeOver", () => {
	const white = [1, 1, 1, 1] as const;

	it("lays a translucent colour over an opaque one, opaque", () => {
		const [r, g, b, a] = compositeOver([0, 0, 0, 0.25], white);
		expect([r, g, b]).toEqual([0.75, 0.75, 0.75]);
		expect(a).toBe(1);
	});

	it("is the top colour when it is opaque, and the one below when it is clear", () => {
		expect(compositeOver([0.2, 0.4, 0.6, 1], white)).toEqual([0.2, 0.4, 0.6, 1]);
		expect(compositeOver([0.2, 0.4, 0.6, 0], white)).toEqual(white);
	});

	it("is clear where both are", () => {
		expect(compositeOver([0.2, 0.4, 0.6, 0], [1, 1, 1, 0])).toEqual([0, 0, 0, 0]);
	});
});

describe("wcagContrast", () => {
	it("is 21 between black and white and 1 between a colour and itself, either way round", () => {
		expect(wcagContrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21, 10);
		expect(wcagContrast([1, 1, 1], [0, 0, 0])).toBeCloseTo(21, 10);
		expect(wcagContrast([0.5, 0.2, 0.9], [0.5, 0.2, 0.9])).toBe(1);
	});

	it("puts #767676 on white at the 4.5:1 line", () => {
		const grey = [0x76 / 255, 0x76 / 255, 0x76 / 255];
		expect(wcagContrast(grey, [1, 1, 1])).toBeCloseTo(4.54, 2);
	});
});
