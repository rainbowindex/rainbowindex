/**
 * A theme's token namespaces as an editor lists them (editor/tokens.ts): plain
 * data read off the resolved theme, one entry per token a namespace holds.
 */

import { describe, expect, test } from "vitest";
import { listThemeTokens } from "../../src/editor/tokens.js";
import { REFERENCE_STOPS } from "../../src/theme/color/ramp.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { themeOf } from "../helpers/engine/theme.js";

const theme = themeOf(`${BRAND_COLOR}
@text { lg: 1.25rem, 1.4; }
@breakpoint { sm: 40rem; md: 48rem; }
@weight { bold: 700; }
`);

describe("listThemeTokens", () => {
	test("returns render-ready namespaces", () => {
		const tokens = listThemeTokens(theme);
		expect(tokens.colors.find((c) => c.name === "brand")).toEqual({
			name: "brand",
			kind: "generative",
		});
		expect(tokens.colorStops).toBe(REFERENCE_STOPS);
		expect(tokens.spacingBase).toMatch(/rem$/);
		expect(tokens.textSizes.find((t) => t.name === "lg")).toEqual({
			name: "lg",
			fontSize: "1.25rem",
			lineHeight: "1.4",
		});
		expect(tokens.breakpoints).toMatchObject({ sm: "40rem", md: "48rem" });
		expect(tokens.fonts).toEqual([]);
		expect(tokens.weights).toMatchObject({ bold: 700 });
	});
});
