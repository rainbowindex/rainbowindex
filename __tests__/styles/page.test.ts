/**
 * The page-wide rules every theme imports after its controls
 * (src/styles/page.css): the one ladder of control heights, set on `:root`,
 * which every sized control reads rather than stating a length of its own.
 */

import { describe, expect, it } from "vitest";
import { rootVariables } from "../helpers/engine/compiled-css.js";
import { compiled, paintOf } from "./controls/reader.js";

describe("the control heights", () => {
	it("are one ladder, set once on `:root` by the page rules, which every sized control reads", async () => {
		// A field, a button, a popup or choice row and the action surface all
		// read the one ladder, so retuning a step or the touch height retunes
		// every family, and none states a length of its own.
		const ladder = Object.fromEntries(
			Object.entries(rootVariables(await compiled())).filter(([name]) =>
				/^--(control|touch)-height/.test(name),
			),
		);
		expect(ladder).toEqual({
			"--control-height-sm": "24px",
			"--control-height-md": "28px",
			"--control-height-lg": "32px",
			"--control-height-xl": "40px",
			"--touch-height": "40px",
			"--control-height": "var(--touch-height)",
		});
		const reads: Array<[string, string, string]> = [
			["field-size", "--field-height", "var(--control-height-lg)"],
			["control-md", "--control-size", "var(--control-height-md)"],
			["popup-row", "min-height", "var(--control-height-md)"],
			["choice-row", "min-height", "var(--control-height-md)"],
			["action-control", "height", "var(--control-height, var(--control-height-lg))"],
		];
		for (const [utility, property, value] of reads) {
			expect((await paintOf(utility))[property], utility).toBe(value);
		}
	});
});
