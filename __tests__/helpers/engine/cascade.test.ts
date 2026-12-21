import { describe, expect, it } from "vitest";
import { compareCascadeKeys } from "../../../src/cascade/ordering.js";
import { compileClassMemo } from "../../../src/engine/class-entry.js";
import {
	cascadeKeyOf,
	emittedPositions,
	expectEmittedInOrder,
	fixedOrderOf,
	variantOrderOf,
} from "./cascade.js";
import { shippedDefaults, themeOf } from "./theme.js";

describe("cascadeKeyOf", () => {
	const theme = themeOf("@breakpoint { md: 48rem; }");

	it("places a rule under its variants, as a compile places it", () => {
		const base = cascadeKeyOf(["padding"]);
		const hover = cascadeKeyOf(["padding"], ["hover"]);
		expect(compareCascadeKeys(base, hover)).toBeLessThan(0);
		expect(compareCascadeKeys(cascadeKeyOf(["padding"], ["md"], theme), base)).toBeGreaterThan(0);
		expect(compileClassMemo("hover:p-4", shippedDefaults())).toMatchObject({ order: hover });
	});

	it("throws for a variant nothing answers, naming it", () => {
		expect(() => cascadeKeyOf(["padding"], ["hovr"])).toThrow(/"hovr"/);
	});
});

describe("variantOrderOf and fixedOrderOf", () => {
	it("read a variant's place in the variant order, and a fixed variant's place in the table", () => {
		expect(variantOrderOf("hover")).toEqual(cascadeKeyOf(["padding"], ["hover"]).variants[0]);
		expect(variantOrderOf("hover")).toEqual(fixedOrderOf("hover"));
		expect(variantOrderOf("md", "@breakpoint { md: 48rem; }")).not.toEqual(variantOrderOf("hover"));
	});

	it("throw for a name nothing answers, naming it", () => {
		expect(() => fixedOrderOf("hovr")).toThrow(/"hovr"/);
		expect(() => fixedOrderOf("toString")).toThrow(/"toString"/);
		expect(() => variantOrderOf("hovr")).toThrow(/"hovr"/);
	});
});

describe("emittedPositions", () => {
	it("is each class's first rule, in the order listed, -1 for none", () => {
		expect(emittedPositions(["hover:p-4", "p-4", "not-a-utility"])).toEqual([
			["hover:p-4", 1],
			["p-4", 0],
			["not-a-utility", -1],
		]);
	});
});

describe("expectEmittedInOrder", () => {
	it("holds for classes whose rules come in the order listed, however they are handed over", () => {
		expectEmittedInOrder(["p-4", "hover:p-4"], shippedDefaults());
	});

	it("fails on an inversion, and on a class with no rule, by name", () => {
		expect(() => expectEmittedInOrder(["hover:p-4", "p-4"], shippedDefaults())).toThrow(
			/out of order/,
		);
		expect(() => expectEmittedInOrder(["p-4", "not-a-utility"], shippedDefaults())).toThrow(
			/not-a-utility/,
		);
	});
});
