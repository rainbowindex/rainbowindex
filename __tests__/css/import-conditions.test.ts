/**
 * The condition after an `@import`'s target (src/css/import-conditions.ts),
 * read as CSS Cascade 5 spells it — `layer` or `layer(…)`, then
 * `supports(…)`, then a media query list, each optional and in that order —
 * into the at-rules an inlined file is wrapped in: the media query list
 * outermost, the layer innermost, as postcss-import wraps one.
 */

import { describe, expect, it } from "vitest";
import { conditionWrappers, openingOf, wrapIn } from "../../src/css/import-conditions.js";

describe("conditionWrappers", () => {
	it.each([
		["", []],
		["screen", [{ name: "media", params: "screen" }]],
		["supports(display: grid)", [{ name: "supports", params: "(display: grid)" }]],
		["layer(base)", [{ name: "layer", params: "base" }]],
		// A bare `layer` is an anonymous one, named ASCII case-insensitively.
		["layer", [{ name: "layer", params: "" }]],
		[
			"LAYER screen",
			[
				{ name: "media", params: "screen" },
				{ name: "layer", params: "" },
			],
		],
		// A word that only starts like `layer` is a media query.
		["layers", [{ name: "media", params: "layers" }]],
		[
			"layer(base) supports(display: grid) screen and (min-width: 40rem)",
			[
				{ name: "media", params: "screen and (min-width: 40rem)" },
				{ name: "supports", params: "(display: grid)" },
				{ name: "layer", params: "base" },
			],
		],
	] as const)("%j: %j", (condition, wrappers) => {
		expect(conditionWrappers(condition)).toEqual(wrappers);
	});
});

describe("the at-rules a condition opens", () => {
	it("opens each as an at-rule, an anonymous layer with no name", () => {
		expect(openingOf({ name: "layer", params: "" })).toBe("@layer");
		expect(openingOf({ name: "media", params: "screen" })).toBe("@media screen");
	});

	it("wraps text in them, outermost first, and leaves text with none as it is", () => {
		expect(wrapIn(".a {}", conditionWrappers("layer(base) screen"))).toBe(
			"@media screen {\n@layer base {\n.a {}\n}\n}",
		);
		expect(wrapIn(".a {}", [])).toBe(".a {}");
	});
});
