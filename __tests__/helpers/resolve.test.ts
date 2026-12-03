import { describe, expect, it } from "vitest";
import { declsOf, resolveClass } from "./resolve.js";
import { readTheme, themeOf } from "./theme.js";

describe("resolveClass", () => {
	it("answers what the class sets as a record, and the order it sets it in", () => {
		const { decls, order } = resolveClass("px-4");
		expect(decls).toEqual({ "padding-inline": "calc(4 * var(--spacing))" });
		expect(order).toEqual(["padding-inline"]);
	});

	it("goes through the parser, so a sign and a shorthand mean what they mean in markup", () => {
		expect(declsOf("-mt-2")).toEqual({ "margin-block-start": "calc(2 * var(--spacing) * -1)" });
		expect(declsOf("aspect-(--ratio)")).toEqual({ "aspect-ratio": "var(--ratio)" });
	});

	it("reads an arbitrary property and the -physical- infix, as the compiler does", () => {
		expect(declsOf("[color:red]")).toEqual({ color: "red" });
		expect(resolveClass("px-physical-4").order).toEqual(["padding-left", "padding-right"]);
	});

	it("answers null declarations, and no order, for a class nothing answers", () => {
		const resolved = resolveClass("not-a-utility");
		expect(resolved.decls).toBeNull();
		expect(resolved.result).toBeNull();
		expect(resolved.order).toEqual([]);
	});

	it("returns the warnings a resolution raised, and their codes", () => {
		const resolved = resolveClass("fluid-nope");
		expect(resolved.decls).toBeNull();
		expect(resolved.codes).toEqual(["RI-1503"]);
		expect(resolved.warnings[0]).toContain('no @fluid range named "nope"');
	});

	it("marks an !important declaration in the record", () => {
		const theme = themeOf("@utility loud { color: red !important; }");
		expect(declsOf("loud", theme)).toEqual({ color: "red !important" });
	});

	it.each(["hover:px-4", "px-4!"])("refuses %s, which the compiler wraps or marks", (cls) => {
		expect(() => resolveClass(cls)).toThrow(/compileClasses/);
	});
});

describe("declsOf", () => {
	it("throws on a class that warns, naming the warning", () => {
		expect(() => declsOf("fluid-nope")).toThrow(/resolveClass\(\)[\s\S]*RI-1503/);
	});
});

describe("resolveClass with a policy", () => {
	it("asks the resolver as the policy says, the parse and the warnings kept", () => {
		// A custom utility named for a built-in warns that it shadows one.
		const { theme: shadowed, codes } = readTheme("@utility flex { gap: 1rem; }");
		expect(codes).toHaveLength(1);
		expect(resolveClass("flex", shadowed).decls).toEqual({ gap: "1rem" });
		expect(resolveClass("flex", shadowed, { builtinsOnly: true })).toMatchObject({
			decls: { display: "flex" },
			codes: [],
		});
	});
});
