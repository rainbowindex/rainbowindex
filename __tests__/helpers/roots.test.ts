import { describe, expect, it } from "vitest";
import { PREFIX_DISPATCH } from "../../src/utilities/index.js";
import { sweepRoots } from "./roots.js";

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
