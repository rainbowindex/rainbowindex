import { describe, expect, it } from "vitest";
import { PREFIX_DISPATCH } from "../../../src/utilities/index.js";
import { negates } from "../../../src/vocabulary/roots.js";
import { rootClasses, sweepRoots } from "./roots.js";

describe("rootClasses", () => {
	const roots = [...PREFIX_DISPATCH.keys()];

	it("writes every dispatch root with each value, signed for every root or the negating ones", () => {
		expect(rootClasses(["4"])).toEqual(roots.map((root) => `${root}-4`));
		expect(rootClasses(["4"], { signed: true })).toEqual(
			roots.flatMap((root) => [`${root}-4`, `-${root}-4`]),
		);
		const negating = rootClasses(["4"], { signed: "negating" });
		expect(negating).toContain("-m-4");
		expect(negating).not.toContain("-flex-4");
		expect(negating.filter((cls) => cls.startsWith("-"))).toEqual(
			roots.filter(negates).map((root) => `-${root}-4`),
		);
	});
});

describe("sweepRoots", () => {
	it("writes every dispatch root with each value, the bare root for an empty one", () => {
		const seen: string[] = [];
		sweepRoots(["", "4"], (cls) => {
			seen.push(cls);
			return null;
		});
		const roots = [...PREFIX_DISPATCH.keys()];
		expect(seen).toEqual(roots.flatMap((root) => [root, `${root}-4`]));
	});

	it("negates each class too when signed, and lists each fault with its class", () => {
		const faults = sweepRoots(["4"], (cls) => (cls === "-p-4" ? "negated" : null), {
			signed: true,
		});
		expect(faults).toEqual(["-p-4: negated"]);
	});

	it("refuses a sweep with no value to try", () => {
		expect(() => sweepRoots([], () => null)).toThrow("a root sweep with nothing to sweep");
	});
});
