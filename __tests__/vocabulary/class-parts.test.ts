/**
 * The parts of a class (vocabulary/class-parts.ts): its variants, its utility
 * and its `!`, cut once; the sign and the `-physical-` infix, each read by one
 * rule; and the arbitrary property. What `ri()` claims from those parts is
 * merge/grammar.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { arbitraryProperty, classParts, cutUtility } from "../../src/vocabulary/class-parts.js";

/** The name with its `-physical-` infix taken out, or null when it has none. */
const logicalName = (name: string): string | null => {
	const cut = cutUtility(name);
	return cut.kind === "name" && cut.physical ? cut.name : null;
};

/** Whether a utility is cut as the negative of another. */
const isNegative = (utility: string): boolean => {
	const cut = cutUtility(utility);
	return cut.kind === "name" && cut.negative;
};

describe("the physical infix", () => {
	it("is taken out ahead of every split", () => {
		expect(logicalName("pl-physical-4")).toBe("pl-4");
		expect(logicalName("border-s-physical-red-500/50")).toBe("border-s-red-500/50");
		expect(logicalName("p-physical-[2rem]")).toBe("p-[2rem]");
		expect(logicalName("bg-physical-(--x)/[50%]")).toBe("bg-(--x)/[50%]");
		expect(logicalName("pl-4")).toBeNull();
		expect(logicalName("-physical-4")).toBeNull();
	});

	it("is never read inside a bracket value", () => {
		expect(logicalName("bg-[url(/a-physical-b.png)]")).toBeNull();
		expect(logicalName("x-physical-y-[1px]")).toBeNull();
	});
});

describe("the parts of a class", () => {
	it("are its variants, its utility and its `!`, cut once", () => {
		expect(classParts("sm:hover:p-4!")).toEqual({
			variants: ["sm", "hover"],
			prefixEnd: 8,
			utility: "p-4",
			important: true,
		});
		expect(classParts("p-4")).toEqual({
			variants: [],
			prefixEnd: -1,
			utility: "p-4",
			important: false,
		});
		expect(classParts("hover:content-['a:b']")).toMatchObject({
			variants: ["hover"],
			utility: "content-['a:b']",
		});
	});

	it("have one sign rule, the `-physical-` infix included", () => {
		expect(isNegative("-mt-4")).toBe(true);
		expect(isNegative("--x")).toBe(false);
		expect(isNegative("-[1px]")).toBe(false);
		expect(isNegative("-")).toBe(false);
		expect(isNegative("-physical-4")).toBe(false);
		expect(isNegative("-mt-physical-4")).toBe(true);
		expect(parseUtility("-mt-physical-4")).toMatchObject({
			utility: "mt",
			value: "4",
			negative: true,
			physical: true,
		});
	});

	it("read an arbitrary property one way", () => {
		expect(arbitraryProperty("[color:red]")).toEqual({ property: "color", value: "red" });
		expect(arbitraryProperty("[--x:a:b]")).toEqual({ property: "--x", value: "a:b" });
		expect(arbitraryProperty("[color:rgb(1,2,3)]")).toEqual({
			property: "color",
			value: "rgb(1,2,3)",
		});
		expect(arbitraryProperty("[-webkit-mask-size:cover]")?.property).toBe("-webkit-mask-size");
		for (const utility of ["[foo_bar:1]", "[Color:red]", "[color:]", "[color:red]/50", "p-4"]) {
			expect(arbitraryProperty(utility), utility).toBeNull();
		}
	});
});
