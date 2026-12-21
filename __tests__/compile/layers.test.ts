/**
 * Where each generated part lands for every `@cascade` shape, the preflight's
 * own `base` layer included: none, one named layer, and a split with and
 * without a base layer.
 */

import { describe, expect, it } from "vitest";
import { layeredSections, type SectionParts, sectionTexts } from "../../src/compile/layers.js";
import type { LayerConfig } from "../../src/theme/resolved-theme.js";

const PARTS: SectionParts = {
	imports: null,
	base: [{ kind: "tokens", css: ":root {}" }],
	preflight: "* {}",
	utilities: ".p-4 {}",
};

const split = (base: string | null): LayerConfig => ({
	mode: "split",
	order: null,
	base,
	utilities: null,
});

describe("layeredSections", () => {
	it.each<[string, LayerConfig | null, string[]]>([
		["no layer", null, [":root {}", "@layer base {\n* {}\n}", ".p-4 {}"]],
		[
			"one named layer",
			{ mode: "one", name: "ri" },
			["@layer ri;", "@layer ri {\n  :root {}\n\n  @layer base {\n  * {}\n  }\n\n  .p-4 {}\n}"],
		],
		[
			"a split with a base layer",
			split("tokens"),
			["@layer tokens {\n  :root {}\n\n  * {}\n}", ".p-4 {}"],
		],
		["a split without one", split(null), [":root {}", "@layer base {\n* {}\n}", ".p-4 {}"]],
	])("places the preflight under %s", (_, layer, sections) => {
		expect(sectionTexts(layeredSections(PARTS, layer))).toEqual(sections);
	});

	it("writes a base layer for the preflight alone", () => {
		const parts = { ...PARTS, base: [], utilities: null };
		expect(sectionTexts(layeredSections(parts, split("tokens")))).toEqual([
			"@layer tokens {\n  * {}\n}",
		]);
	});
});
