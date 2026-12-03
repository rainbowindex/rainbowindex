/**
 * A width, grow or shrink step is its root's ladder's to read, the bare class
 * included (utilities/borders.ts, utilities/layout.ts): no static table
 * restates what the ladder writes, so `border-2` is split like `border-3` and
 * claimed by the root like every other width. And a spacing multiple is
 * written one way, `calc(<n> * var(--spacing))`, wherever a family writes one
 * (utilities/values.ts `spacingMultiple`).
 */

import { describe, expect, it } from "vitest";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { STATIC_CLASS_NAMES } from "../../src/utilities/statics.js";
import { riFor } from "../helpers/merge.js";
import { radius } from "../helpers/emitted.js";
import { emits } from "../helpers/rows.js";
import { compileClasses } from "../helpers/rules.js";
import { defaultTheme, readTheme } from "../helpers/theme.js";

const ri = riFor();

/** The width, grow and shrink steps a static table used to hold beside the ladder. */
const LADDER_STEPS = [
	"border",
	"border-0",
	"border-2",
	"border-4",
	"border-8",
	"border-t",
	"border-x",
	"border-be",
	"outline",
	"grow",
	"grow-0",
	"shrink",
	"shrink-0",
];

describe("a width, grow or shrink step is read by its root's ladder", () => {
	emits([
		["border", { "border-width": "1px" }],
		["border-0", { "border-width": "0px" }],
		["border-2", { "border-width": "2px" }],
		["border-8", { "border-width": "8px" }],
		["border-3", { "border-width": "3px" }],
		["border-t", { "border-block-start-width": "1px" }],
		["border-x", { "border-inline-width": "1px" }],
		["outline", { "outline-style": "var(--ri-outline-style, solid)", "outline-width": "1px" }],
		["grow", { "flex-grow": "1" }],
		["grow-0", { "flex-grow": "0" }],
		["shrink", { "flex-shrink": "1" }],
		["shrink-0", { "flex-shrink": "0" }],
	]);

	it("is no static: the parser splits a step as it splits every other value of the root", () => {
		for (const cls of LADDER_STEPS) expect(STATIC_CLASS_NAMES, cls).not.toContain(cls);
		expect(parseUtility("border-2")).toMatchObject({ utility: "border", value: "2" });
		expect(parseUtility("grow-0")).toMatchObject({ utility: "grow", value: "0" });
	});

	it("is answered by a custom root of the family, as every other step is", () => {
		const { theme, codes } = readTheme("@utility border-* { --w: var(--value); }");
		// The shadow is reported for the family, and every step of it is the body.
		expect(codes).toEqual(["RI-1032"]);
		for (const cls of ["border-2", "border-3"]) {
			const { css } = compileClasses([cls], theme);
			expect(css).toContain(`--w: ${cls.slice("border-".length)}`);
			expect(css).not.toContain("border-width");
		}
	});

	it("is still offered", () => {
		const names = new Set(enumerateClassNames(defaultTheme()).classes.map(({ name }) => name));
		for (const cls of LADDER_STEPS) expect(names.has(cls), cls).toBe(true);
	});

	it("is claimed as it was: a bare width conflicts with a numbered one, and not with a style", () => {
		expect(ri("border border-2")).toBe("border-2");
		expect(ri("border-t-4 border-t")).toBe("border-t");
		expect(ri("grow grow-0")).toBe("grow-0");
		expect(ri("shrink-0 shrink")).toBe("shrink");
		expect(ri("outline outline-2")).toBe("outline-2");
		expect(ri("outline-dashed outline")).toBe("outline-dashed outline");
		expect(ri("border-dashed border")).toBe("border-dashed border");
	});
});

describe("a spacing multiple is written one way", () => {
	emits([
		["p-4", { padding: "calc(4 * var(--spacing))" }],
		["-m-4", { margin: "calc(4 * var(--spacing) * -1)" }],
		["rounded-4", { "border-radius": radius("4") }],
		["rounded-1_5", { "border-radius": radius("1.5") }],
		["rounded-0", { "border-radius": "0px" }],
	]);

	it("in a mask stop's position, zero included", () => {
		expect(compileClasses(["mask-linear-from-4"]).css).toContain(
			"--ri-mask-linear-from-position: calc(4 * var(--spacing))",
		);
		expect(compileClasses(["mask-linear-from-0"]).css).toContain(
			"--ri-mask-linear-from-position: 0px",
		);
	});
});
