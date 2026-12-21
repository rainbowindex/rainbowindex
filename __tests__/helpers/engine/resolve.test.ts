import { describe, expect, it } from "vitest";
import { parseUtility } from "../../../src/utilities/parser.js";
import { hearing } from "../kit/diagnostics.js";
import { declsOf, resolveClass, resolveRequest, resolverContext } from "./resolve.js";
import { readTheme, themeOf } from "./theme.js";

describe("resolveClass", () => {
	it("answers what the class sets in order, and that as a record and as its properties", () => {
		const { emitted, decls, order } = resolveClass("px-4");
		expect(emitted).toEqual([["padding-inline", "calc(4 * var(--spacing))"]]);
		expect(decls).toEqual({ "padding-inline": "calc(4 * var(--spacing))" });
		expect(order).toEqual(["padding-inline"]);
	});

	it("keeps a property set twice in `emitted` and `order`, and its last value in `decls`", () => {
		const theme = themeOf("@utility fallback { width: 100vh; width: 100dvh; }");
		const { emitted, decls, order } = resolveClass("fallback", theme);
		expect(emitted).toEqual([
			["width", "100vh"],
			["width", "100dvh"],
		]);
		expect(decls).toEqual({ width: "100dvh" });
		expect(order).toEqual(["width", "width"]);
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
		expect(resolved.emitted).toBeNull();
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

describe("resolveRequest", () => {
	it("resolves a request as resolveClass resolves the parse it stands for", () => {
		expect(resolveRequest(parseUtility("px-4"))).toEqual(resolveClass("px-4"));
	});

	it("keeps what resolving the request reported", () => {
		const { result, codes } = resolveRequest({ ...parseUtility("p-full"), negative: false });
		expect(result).not.toBeNull();
		expect(codes).toEqual(["RI-1018"]);
	});
});

describe("resolverContext", () => {
	it("cuts the parsed class at the root it is handed", () => {
		const { value: ctx, codes } = hearing((report) => resolverContext("-x-4", "x", report));
		expect([ctx.value, codes]).toEqual(["4", []]);
	});
});
