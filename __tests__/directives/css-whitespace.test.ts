/**
 * Directive bodies are CSS text, so they are trimmed and split by CSS
 * whitespace — space, tab and the three line breaks — and nothing wider: a
 * no-break space CSS reads as part of the token beside it stays in the value.
 */

import { describe, expect, it } from "vitest";
import { themeOf } from "../helpers/engine/theme.js";

const NBSP = " ";

describe("a directive body is trimmed as CSS", () => {
	it("trims the CSS whitespace around a value", () => {
		expect(themeOf("@rounded {\n\t card: \t4px \n; }").radii.card).toBe("4px");
	});

	it("keeps a no-break space at a value's edge, which CSS reads as text", () => {
		expect(themeOf(`@rounded { card: 4px${NBSP}; }`).radii.card).toBe(`4px${NBSP}`);
		expect(themeOf(`@text { lead: ${NBSP}1.25rem; }`).text.lead).toMatchObject({
			fontSize: `${NBSP}1.25rem`,
		});
	});

	it("reads `not` in @source before any CSS whitespace", () => {
		expect(themeOf('@source not\t"x/**";').sources).toEqual([
			{ kind: "glob", pattern: "x/**", negated: true },
		]);
	});
});
