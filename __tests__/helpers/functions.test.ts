import { describe, expect, it } from "vitest";
import { compileFunctions, functionValue } from "./functions.js";

describe("compileFunctions", () => {
	it("compiles a value's function calls, with nothing reported", () => {
		expect(compileFunctions("--spacing(4)")).toMatchObject({
			value: "calc(4 * var(--spacing))",
			codes: [],
			found: [],
		});
	});

	it("hands back what a call reported, by code and as the diagnostic", () => {
		const compiled = compileFunctions("--spacing(abc)");
		expect(compiled.codes).toHaveLength(1);
		expect(compiled.found[0]?.code).toBe(compiled.codes[0]);
	});
});

describe("functionValue", () => {
	it("is the compiled value of a call that compiled quietly", () => {
		expect(functionValue("--spacing(4)")).toBe("calc(4 * var(--spacing))");
	});

	it("throws for a call that warned, naming the loud reader", () => {
		expect(() => functionValue("--spacing(abc)")).toThrow(/compileFunctions\(\)[\s\S]*\[RI-/);
	});
});
