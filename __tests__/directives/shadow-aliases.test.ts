/**
 * The `@shadow` alias (directives/scales.ts): `alias: shadow-md`
 * becomes `var(--shadow-md)` once the whole scale is in, whichever block
 * declares the target, and a target nothing declares (RI-1123) or a chain that
 * comes back on itself (RI-1125) is reported and left as written.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { readTheme } from "../helpers/engine/theme.js";

describe("a @shadow alias", () => {
	it("is a var() of its target, declared in a later block too", () => {
		const { theme, codes } = readTheme(
			"@shadow { alias: shadow-md; }\n@shadow { md: 0 1px black; }",
		);
		expect(codes).toEqual([]);
		expect(theme.shadows.alias).toBe("var(--shadow-md)");
	});

	it("resolves each hop of a chain, which is no cycle", () => {
		const { theme, codes } = readTheme(
			"@shadow { md: 0 1px black;\n\tb: shadow-md;\n\tc: shadow-b; }",
		);
		expect(codes).toEqual([]);
		expect(theme.shadows.c).toBe("var(--shadow-b)");
		expect(theme.shadows.b).toBe("var(--shadow-md)");
	});

	it("to a token nothing declares stays as written, with RI-1123", () => {
		const read = readTheme("@shadow { alias: shadow-nope; }");
		expect(read.theme.shadows.alias).toBe("shadow-nope");
		expect(read.codes).toEqual(["RI-1123"]);
		expect(withCode(read, "RI-1123")).toEqual([expect.stringContaining('"nope"')]);
	});

	// A cycle would emit var() references pointing at each other, which CSS calls
	// guaranteed-invalid: the shadow resolves to nothing with no hint as to why.
	it("in a cycle stays as written, with RI-1125 for each entry of it", () => {
		const read = readTheme("@shadow { a: shadow-b;\n\tb: shadow-a; }");
		expect(read.codes).toEqual(["RI-1125", "RI-1125"]);
		expect(read.theme.shadows.a).toBe("shadow-b");
		expect(read.theme.shadows.b).toBe("shadow-a");
	});

	it("to itself stays as written, with RI-1125", () => {
		const read = readTheme("@shadow { a: shadow-a; }");
		expect(read.theme.shadows.a).toBe("shadow-a");
		expect(withCode(read, "RI-1125")).toEqual([expect.stringContaining('"a: shadow-a"')]);
	});
});
