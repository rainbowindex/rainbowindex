/**
 * The font metrics table's renderer (scripts/generate-font-metrics.mjs): what
 * it writes for a family, and the family it refuses. Whether the committed
 * table is what it renders is core/generated.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { renderMetrics } from "../../scripts/generate-font-metrics.mjs";

describe("the font metrics", () => {
	it("refuse a family capsize has no average character width for", () => {
		// The fallback is sized from that width. Skipped with a warning, the
		// family left the table while the script still listed it and exited 0.
		const metrics = {
			familyName: "Sans",
			ascent: 900,
			descent: -200,
			lineGap: 0,
			unitsPerEm: 1000,
			category: "sans-serif",
		};
		expect(renderMetrics([{ ...metrics, xWidthAvg: 450 }])).toContain(
			'\t"sans": [900, -200, 0, 1000, 450, "sans-serif"],',
		);
		expect(() => renderMetrics([metrics])).toThrow("Sans: no xWidthAvg");
	});
});
