/**
 * The spacing family (utilities/spacing.ts): padding, margin, gap, inset and
 * scroll margin/padding on the spacing scale, the space between children, and
 * RI-1018. Each row is a class and every declaration it sets, read the way the
 * compiler reads it.
 */

import { describe, expect, test } from "vitest";
import { withCode } from "../helpers/diagnostics.js";
import { resolveClass } from "../helpers/resolve.js";
import { BETWEEN_CHILDREN, spacing } from "../helpers/emitted.js";
import { emits } from "../helpers/rows.js";
import { defaultTheme } from "../helpers/theme.js";

describe("each root's property", () => {
	// A physical side spelling (`pt`, `pl`) writes the logical property, as `mt`
	// and `top` do.
	emits([
		["p-4", { padding: "calc(4 * var(--spacing))" }],
		["px-2", { "padding-inline": "calc(2 * var(--spacing))" }],
		["py-0", { "padding-block": "0px" }],
		["pt-4", { "padding-block-start": "calc(4 * var(--spacing))" }],
		["pl-4", { "padding-inline-start": "calc(4 * var(--spacing))" }],
		["ps-4", { "padding-inline-start": "calc(4 * var(--spacing))" }],
		["pe-4", { "padding-inline-end": "calc(4 * var(--spacing))" }],
		["pbs-4", { "padding-block-start": "calc(4 * var(--spacing))" }],
		["pbe-4", { "padding-block-end": "calc(4 * var(--spacing))" }],
		["mx-4", { "margin-inline": "calc(4 * var(--spacing))" }],
		["ms-4", { "margin-inline-start": "calc(4 * var(--spacing))" }],
		["me-4", { "margin-inline-end": "calc(4 * var(--spacing))" }],
		["mbs-4", { "margin-block-start": "calc(4 * var(--spacing))" }],
		["mbe-4", { "margin-block-end": "calc(4 * var(--spacing))" }],
		["gap-4", { gap: "calc(4 * var(--spacing))" }],
		["gap-x-4", { "column-gap": "calc(4 * var(--spacing))" }],
		["inset-4", { inset: "calc(4 * var(--spacing))" }],
		["top-4", { "inset-block-start": "calc(4 * var(--spacing))" }],
		["left-4", { "inset-inline-start": "calc(4 * var(--spacing))" }],
		["inset-s-4", { "inset-inline-start": "calc(4 * var(--spacing))" }],
		["inset-e-4", { "inset-inline-end": "calc(4 * var(--spacing))" }],
		["inset-bs-4", { "inset-block-start": "calc(4 * var(--spacing))" }],
		["inset-be-4", { "inset-block-end": "calc(4 * var(--spacing))" }],
		["scroll-m-4", { "scroll-margin": "calc(4 * var(--spacing))" }],
		["scroll-mx-4", { "scroll-margin-inline": "calc(4 * var(--spacing))" }],
		["scroll-ms-4", { "scroll-margin-inline-start": "calc(4 * var(--spacing))" }],
		["scroll-mt-4", { "scroll-margin-block-start": "calc(4 * var(--spacing))" }],
		["scroll-mbs-4", { "scroll-margin-block-start": "calc(4 * var(--spacing))" }],
		["scroll-mbe-[10px]", { "scroll-margin-block-end": "10px" }],
		["scroll-p-4", { "scroll-padding": "calc(4 * var(--spacing))" }],
		["scroll-pbs-4", { "scroll-padding-block-start": "calc(4 * var(--spacing))" }],
		["scroll-pbe-4", { "scroll-padding-block-end": "calc(4 * var(--spacing))" }],
	]);
});

describe("the spacing scale", () => {
	// Any number is a multiple of `--spacing`, dot decimals included; `px` is
	// one pixel; a bracket is the value as written; a sign negates each.
	emits([
		["p-50", { padding: "calc(50 * var(--spacing))" }],
		["px-3.75", { "padding-inline": "calc(3.75 * var(--spacing))" }],
		["p-px", { padding: "1px" }],
		["gap-px", { gap: "1px" }],
		["top-px", { "inset-block-start": "1px" }],
		["inset-px", { inset: "1px" }],
		["p-[13px]", { padding: "13px" }],
		["inset-be-[10px]", { "inset-block-end": "10px" }],
		["m-auto", { margin: "auto" }],
		["inset-bs-auto", { "inset-block-start": "auto" }],
		["-m-4", { margin: "calc(4 * var(--spacing) * -1)" }],
		["-m-0.75", { margin: "calc(0.75 * var(--spacing) * -1)" }],
		["-m-px", { margin: "-1px" }],
		["-top-px", { "inset-block-start": "-1px" }],
		["-scroll-mbs-4", { "scroll-margin-block-start": "calc(4 * var(--spacing) * -1)" }],
	]);

	// A fraction is an inset's alone (sizing.test.ts holds the fraction's
	// arithmetic): padding and margin take none.
	emits([
		["inset-1/2", { inset: "50%" }],
		["inset-x-1/3", { "inset-inline": "33.333333%" }],
		["top-1/2", { "inset-block-start": "50%" }],
		["inset-bs-1/2", { "inset-block-start": "50%" }],
		["inset-7/9", { inset: "calc(7 / 9 * 100%)" }],
		["-inset-1/2", { inset: "-50%" }],
		["-inset-7/9", { inset: "calc(calc(7 / 9 * 100%) * -1)" }],
		["p-1/2", null],
	]);
});

/**
 * `space-*` sets each child's margin on the side the flow continues from, read
 * through a reverse flag, so `space-x-reverse` flips it without a second rule.
 * The rule targets every child but the last.
 */
describe("the space between children", () => {
	emits(
		[
			[
				"space-x-4",
				{
					"--ri-space-x-reverse": "0",
					"margin-inline-start": `calc(${spacing("4")} * var(--ri-space-x-reverse))`,
					"margin-inline-end": `calc(${spacing("4")} * calc(1 - var(--ri-space-x-reverse)))`,
				},
			],
			[
				"space-y-2",
				{
					"--ri-space-y-reverse": "0",
					"margin-block-start": `calc(${spacing("2")} * var(--ri-space-y-reverse))`,
					"margin-block-end": `calc(${spacing("2")} * calc(1 - var(--ri-space-y-reverse)))`,
				},
			],
			[
				"-space-x-4",
				{
					"--ri-space-x-reverse": "0",
					"margin-inline-start": "calc(calc(4 * var(--spacing) * -1) * var(--ri-space-x-reverse))",
					"margin-inline-end":
						"calc(calc(4 * var(--spacing) * -1) * calc(1 - var(--ri-space-x-reverse)))",
				},
			],
			[
				"space-x-px",
				{
					"--ri-space-x-reverse": "0",
					"margin-inline-start": "calc(1px * var(--ri-space-x-reverse))",
					"margin-inline-end": "calc(1px * calc(1 - var(--ri-space-x-reverse)))",
				},
			],
			["space-x-reverse", { "--ri-space-x-reverse": "1" }],
			["space-y-reverse", { "--ri-space-y-reverse": "1" }],
		],
		defaultTheme(),
		{ nestedSelector: BETWEEN_CHILDREN },
	);
});

/**
 * `scroll-margin` takes lengths only. `auto` and a percentage are not in its
 * grammar, so a class writing them would compile to a declaration the browser
 * drops; Tailwind has neither class, and an arbitrary value stays the author's
 * to choose. `scroll-padding` does take a percentage.
 */
describe("scroll margin keywords", () => {
	test.each(["scroll-m", "scroll-mx", "scroll-mt", "scroll-ms", "scroll-mbe"])(
		"%s-auto and %s-full resolve to nothing, signed or not",
		(root) => {
			for (const name of [`${root}-auto`, `${root}-full`, `-${root}-auto`, `-${root}-full`]) {
				expect(resolveClass(name), name).toMatchObject({ decls: null, warnings: [] });
			}
		},
	);

	emits([
		["scroll-m-px", { "scroll-margin": "1px" }],
		["scroll-m-[10%]", { "scroll-margin": "10%" }],
	]);

	// The percentage, with RI-1018.
	emits([["scroll-p-full", { "scroll-padding": "100%" }]], defaultTheme(), {
		codes: ["RI-1018"],
	});
});

/**
 * RI-1018 is raised by the dispatch once the root's reading answered, for the
 * roots the spacing family names: `full` on padding, margin, gap, space and
 * scroll padding is 100% of the containing block's width, which is almost
 * never meant. An inset is where `full` is the positioning idiom, so it stays
 * quiet there, as on a class that emits nothing.
 */
describe("RI-1018", () => {
	const message = (cls: string) =>
		`[RI-1018] "${cls}" resolves to 100% of the containing block's width, which is rarely what you want. If it is, use an arbitrary value such as "${cls.slice(0, -4)}[100%]".`;

	const FULL = [
		["p-full", { padding: "100%" }],
		["mx-full", { "margin-inline": "100%" }],
		["gap-x-full", { "column-gap": "100%" }],
		["scroll-pt-full", { "scroll-padding-block-start": "100%" }],
		["-m-full", { margin: "-100%" }],
		[
			"space-y-full",
			{
				"--ri-space-y-reverse": "0",
				"margin-block-start": "calc(100% * var(--ri-space-y-reverse))",
				"margin-block-end": "calc(100% * calc(1 - var(--ri-space-y-reverse)))",
			},
		],
	] as const;

	describe("compiles", () => {
		emits(FULL, defaultTheme(), { codes: ["RI-1018"] });
	});

	// The message names the class as written — the signed one too — and the
	// arbitrary spelling to use instead.
	test.each(FULL.map(([cls]) => cls))("%s warns naming the class", (cls) => {
		expect(withCode(resolveClass(cls), "RI-1018")).toEqual([message(cls)]);
	});

	// These stay quiet.
	emits([
		["top-full", { "inset-block-start": "100%" }],
		["-top-full", { "inset-block-start": "-100%" }],
		["inset-x-full", { "inset-inline": "100%" }],
		["-inset-x-full", { "inset-inline": "-100%" }],
		["start-full", { "inset-inline-start": "100%" }],
		["p-4", { padding: "calc(4 * var(--spacing))" }],
		["scroll-m-full", null],
	]);
});
