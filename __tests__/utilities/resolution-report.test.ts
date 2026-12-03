/**
 * Where a resolution reports what it finds: one route, the caller's report,
 * for a family's own finding (spacing.ts, fluid.ts), one the dispatch raises
 * for a class that still resolves (index.ts), and what a custom body's applied
 * classes find (custom.ts), each in the order it is found.
 */

import { describe, expect, it } from "vitest";
import { resolveClass } from "../helpers/resolve.js";
import { readTheme } from "../helpers/theme.js";

describe("a resolution reports what it finds through one route", () => {
	it("carries every code a resolution finds to the caller, as a diagnostic", () => {
		// A family's own finding (spacing.ts), and one the dispatch raises
		// (index.ts) for a class that still resolves.
		const scope = resolveClass("fluid-zzz");
		expect(scope.result).toBeNull();
		expect(scope.warnings).toEqual([
			'[RI-1503] fluid-zzz: no @fluid range named "zzz". Define one with @fluid zzz { min: …; max: …; }.',
		]);
		const full = resolveClass("p-full");
		expect(full.result).not.toBeNull();
		expect(full.codes).toEqual(["RI-1018"]);
	});

	it("hands a custom body's cut @apply cycle to the caller's report, as a diagnostic", () => {
		const sheet = readTheme(
			"@utility loop-a { @apply loop-b p-2; }\n@utility loop-b { @apply loop-a m-2; }",
		);
		expect(sheet.codes).toEqual([]);
		const loop = resolveClass("loop-a", sheet.theme);
		expect(loop.result).not.toBeNull();
		// The cut leaves the inner `loop-a` with nothing to emit, which is said
		// once, where it is cut: the body that applied it does not call it unknown.
		expect(loop.warnings).toEqual([
			'[RI-1005] Circular @apply in @utility "loop-a". Break the cycle. The inner @apply was skipped.',
		]);
		expect(loop.codes).toEqual(["RI-1005"]);
	});

	it("reports what a body's applied classes find, in the order they find it", () => {
		const sheet = readTheme("@utility card { @apply p-full zzz; }");
		expect(sheet.codes).toEqual([]);
		expect(resolveClass("card", sheet.theme).codes).toEqual(["RI-1018", "RI-1005"]);
	});
});
