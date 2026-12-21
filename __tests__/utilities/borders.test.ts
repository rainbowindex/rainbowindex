/**
 * Border widths, colours and styles, radii and corner shapes, dividers and
 * outlines: src/utilities/borders.ts.
 */

import { describe, expect, it, test } from "vitest";
import { BORDERS } from "../../src/utilities/borders.js";
import { BETWEEN_CHILDREN, radius } from "../helpers/fixtures/emitted.js";
import { emits, everyStatic } from "../helpers/engine/emits.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { readTheme, shippedDefaults } from "../helpers/engine/theme.js";

/** What an outline width writes, in order: the width, drawn in the style slot's style (solid when unset). */
const outlineWidth = (width: string) => ({
	"outline-style": "var(--ri-outline-style, solid)",
	"outline-width": width,
});

describe("every static the family's table lists", () => {
	everyStatic(BORDERS.statics ?? {});
});

describe("border widths", () => {
	emits([
		["border", { "border-width": "1px" }],
		["border-0", { "border-width": "0px" }],
		["border-2", { "border-width": "2px" }],
		["border-3", { "border-width": "3px" }],
		["border-4", { "border-width": "4px" }],
		["border-8", { "border-width": "8px" }],
		["border-[3px]", { "border-width": "3px" }],
		// A length in brackets is a width, whatever its unit, not a colour.
		["border-[1rem]", { "border-width": "1rem" }],
		["border-[length:1rem]", { "border-width": "1rem" }],
		["border-[length:var(--my-width)]", { "border-width": "var(--my-width)" }],
		["border-(length:--my-width)", { "border-width": "var(--my-width)" }],
		// Every side is logical: t/b are the block sides, l/r the inline ones.
		["border-t", { "border-block-start-width": "1px" }],
		["border-b", { "border-block-end-width": "1px" }],
		["border-l", { "border-inline-start-width": "1px" }],
		["border-r", { "border-inline-end-width": "1px" }],
		["border-s", { "border-inline-start-width": "1px" }],
		["border-e", { "border-inline-end-width": "1px" }],
		["border-x", { "border-inline-width": "1px" }],
		["border-y", { "border-block-width": "1px" }],
		["border-bs", { "border-block-start-width": "1px" }],
		["border-be", { "border-block-end-width": "1px" }],
		["border-bs-2", { "border-block-start-width": "2px" }],
		["border-t-2", { "border-block-start-width": "2px" }],
		["border-b-5", { "border-block-end-width": "5px" }],
		["border-l-4", { "border-inline-start-width": "4px" }],
		["border-r-6", { "border-inline-end-width": "6px" }],
		["border-s-8", { "border-inline-start-width": "8px" }],
		["border-e-7", { "border-inline-end-width": "7px" }],
		["border-x-2", { "border-inline-width": "2px" }],
		["border-y-3", { "border-block-width": "3px" }],
	]);
});

describe("border colours and styles", () => {
	emits([
		["border-[#ff0000]", { "border-color": "#ff0000" }],
		["border-[color:var(--my-color)]", { "border-color": "var(--my-color)" }],
		["border-(color:--my-color)", { "border-color": "var(--my-color)" }],
		// An unhinted var() could be either; the colour reading is tried first.
		["border-(--my-color)", { "border-color": "var(--my-color)" }],
		["border-solid", { "border-style": "solid" }],
		["border-dashed", { "border-style": "dashed" }],
		["border-dotted", { "border-style": "dotted" }],
		["border-double", { "border-style": "double" }],
		["border-hidden", { "border-style": "hidden" }],
		["border-none", { "border-style": "none" }],
	]);
});

describe("radii", () => {
	emits([
		// A radius is a spacing multiple, `none`, `full` or arbitrary.
		["rounded-4", { "border-radius": radius("4") }],
		["rounded-1_5", { "border-radius": radius("1.5") }],
		["rounded-0", { "border-radius": "0px" }],
		["rounded-none", { "border-radius": "0px" }],
		["rounded-full", { "border-radius": "calc(infinity * 1px)" }],
		["rounded-[12px]", { "border-radius": "12px" }],
		// A side sets its two logical corners; a corner sets one.
		[
			"rounded-t-4",
			{ "border-start-start-radius": radius("4"), "border-start-end-radius": radius("4") },
		],
		[
			"rounded-s-2",
			{ "border-start-start-radius": radius("2"), "border-end-start-radius": radius("2") },
		],
		[
			"rounded-e-2",
			{ "border-start-end-radius": radius("2"), "border-end-end-radius": radius("2") },
		],
		[
			"rounded-bs-2",
			{ "border-start-start-radius": radius("2"), "border-start-end-radius": radius("2") },
		],
		[
			"rounded-be-2",
			{ "border-end-start-radius": radius("2"), "border-end-end-radius": radius("2") },
		],
		["rounded-tl-2", { "border-start-start-radius": radius("2") }],
		["rounded-tr-2", { "border-start-end-radius": radius("2") }],
		["rounded-bl-2", { "border-end-start-radius": radius("2") }],
		["rounded-br-2", { "border-end-end-radius": radius("2") }],
		["rounded-ss-2", { "border-start-start-radius": radius("2") }],
		["rounded-se-2", { "border-start-end-radius": radius("2") }],
		["rounded-es-2", { "border-end-start-radius": radius("2") }],
		["rounded-ee-2", { "border-end-end-radius": radius("2") }],
	]);

	// A named radius is a `@rounded` token, and the shipped theme declares none.
	emits([
		["rounded", null],
		["rounded-t", null],
		["rounded-tl", null],
		["rounded-lg", null],
		["rounded-t-lg", null],
	]);
});

describe("corner shapes", () => {
	// A shape sets the shape, then resets the radius scale to 1, so a
	// `rounded-scale-*` set for another shape does not carry over.
	const shapes: readonly (readonly [cls: string, shape: string])[] = [
		["corner-round", "round"],
		["corner-scoop", "scoop"],
		["corner-bevel", "bevel"],
		["corner-notch", "notch"],
		["corner-square", "square"],
		["corner-squircle", "squircle"],
		["corner-[superellipse(2)]", "superellipse(2)"],
	];
	emits(
		shapes.map(
			([cls, shape]) => [cls, { "corner-shape": shape, "--ri-rounded-scale": "1" }] as const,
		),
	);

	// A radius scale sets the slot every numeric radius multiplies by.
	emits([
		["rounded-scale-none", { "--ri-rounded-scale": "1" }],
		["rounded-scale-2", { "--ri-rounded-scale": "2" }],
		["rounded-scale-[1.8]", { "--ri-rounded-scale": "1.8" }],
	]);
});

describe("dividers", () => {
	// A divider's width falls on the side the reverse flag picks, so
	// `divide-*-reverse` flips it without restating the width. Every divider
	// targets every child but the last.
	emits(
		[
			[
				"divide-x",
				{
					"--ri-divide-x-reverse": "0",
					"border-inline-start-width": "calc(1px * var(--ri-divide-x-reverse))",
					"border-inline-end-width": "calc(1px * calc(1 - var(--ri-divide-x-reverse)))",
				},
			],
			[
				"divide-y",
				{
					"--ri-divide-y-reverse": "0",
					"border-block-start-width": "calc(1px * var(--ri-divide-y-reverse))",
					"border-block-end-width": "calc(1px * calc(1 - var(--ri-divide-y-reverse)))",
				},
			],
			[
				"divide-y-[3px]",
				{
					"--ri-divide-y-reverse": "0",
					"border-block-start-width": "calc(3px * var(--ri-divide-y-reverse))",
					"border-block-end-width": "calc(3px * calc(1 - var(--ri-divide-y-reverse)))",
				},
			],
			["divide-x-reverse", { "--ri-divide-x-reverse": "1" }],
			["divide-y-reverse", { "--ri-divide-y-reverse": "1" }],
			["divide-solid", { "border-style": "solid" }],
			["divide-dashed", { "border-style": "dashed" }],
			["divide-dotted", { "border-style": "dotted" }],
			["divide-double", { "border-style": "double" }],
			["divide-hidden", { "border-style": "hidden" }],
			["divide-none", { "border-style": "none" }],
		],
		shippedDefaults(),
		{ nestedSelector: BETWEEN_CHILDREN },
	);
});

describe("outlines", () => {
	emits([
		["outline-offset-2", { "outline-offset": "2px" }],
		["outline-offset--1", { "outline-offset": "-1px" }],
		["outline-offset-[0.25rem]", { "outline-offset": "0.25rem" }],
		["-outline-offset-2", { "outline-offset": "calc(2px * -1)" }],
		// A colour in brackets, hinted or not, is the colour, not the width.
		["outline-[#ff0000]", { "outline-color": "#ff0000" }],
		["outline-[rgb(255,0,0)]", { "outline-color": "rgb(255,0,0)" }],
		["outline-[color:var(--my-color)]", { "outline-color": "var(--my-color)" }],
		["outline-[var(--c)]", { "outline-color": "var(--c)" }],
		["outline-(--c)", { "outline-color": "var(--c)" }],
		// The transparent-outline accessibility hack: forced-colours mode still draws it.
		["outline-hidden", { outline: "2px solid transparent", "outline-offset": "2px" }],
	]);

	// A width alone would draw nothing: `outline-style` starts at `none`, and no
	// preflight rule sets it outside :focus-visible.
	// Each draws in the style slot's style, solid by default.
	emits(
		[
			["outline", "1px"],
			["outline-0", "0px"],
			["outline-2", "2px"],
			["outline-4", "4px"],
			["outline-[3px]", "3px"],
			["outline-[5px]", "5px"],
			["outline-(length:--w)", "var(--w)"],
			["outline-[length:var(--my-width)]", "var(--my-width)"],
		].map(([cls, width]) => [cls, outlineWidth(width)] as const),
	);

	// A style sets the slot every width reads, then the style itself.
	emits(
		["solid", "dashed", "dotted", "double", "none"].map(
			(style) =>
				[`outline-${style}`, { "--ri-outline-style": style, "outline-style": style }] as const,
		),
	);

	// The slot is a custom property, so it inherits unless registered: under
	// `<div class="outline-none"><button class="outline-2">` the button would
	// read its ancestor's `none` and draw no ring. Registering it
	// `inherits: false` with `solid` as the initial value stops the value
	// crossing the element boundary; Tailwind registers `--tw-outline-style`
	// identically.
	test.each(["outline-2", "outline-none", "outline-dashed", "outline-[3px]"])(
		"%s registers the style slot so a descendant cannot inherit it",
		(cls) => {
			const { css, registrations, codes } = compileClasses([cls]);
			expect(codes).toEqual([]);
			expect(css).toContain("--ri-outline-style");
			// Registered, as every slot is, `inherits: false` (engine/support-blocks.ts).
			expect(registrations.find(({ name }) => name === "--ri-outline-style")).toEqual({
				name: "--ri-outline-style",
				syntax: '"*"',
				initial: "solid",
			});
		},
	);
});

/**
 * A divider's row states its order: the style, then the colour. So
 * `divide-solid` stays the style when the theme names a colour `solid`, and
 * `divide-solid-500` is that colour, as `border-solid-500` is — the colour
 * reading used to refuse every name a style begins, so the class compiled to
 * nothing.
 */
describe("a divider's style before its colour", () => {
	// A colour named after a keyword is reported (RI-1102, RI-1124), and kept.
	const sheet = readTheme("@color { solid: 0.5 250; none: 0.4 120; }");
	const { theme } = sheet;
	it("reports the colours named after keywords", () => {
		expect(sheet.codes).toEqual(["RI-1102", "RI-1124"]);
	});
	emits(
		[
			["divide-solid", { "border-style": "solid" }],
			["divide-solid-500", { "border-color": "var(--color-solid-500)" }],
			["divide-none-500", { "border-color": "var(--color-none-500)" }],
		],
		theme,
		{ nestedSelector: BETWEEN_CHILDREN },
	);
	emits([["border-solid-500", { "border-color": "var(--color-solid-500)" }]], theme);
});
