/**
 * The fluid utilities — `text-fluid-*`, the `*-fluid-*` spacing family and the
 * `fluid-<name>` range scopes — and the one ramp they write
 * (src/utilities/fluid.ts, read by typography.ts and spacing.ts).
 *
 * A ramp never bakes the range in: it reads the scope's bounds, then the
 * family's, then the global `@fluid` range, all as `:root` variables, so a
 * range declared in CSS moves every ramp without a recompile. The theme only
 * decides whether a range exists at all, and the unit and multiplier.
 */

import { describe, expect, it, test } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { fluidRamp as ramp } from "../helpers/fixtures/emitted.js";
import { declsOf, resolveClass } from "../helpers/engine/resolve.js";
import { emits } from "../helpers/engine/emits.js";
import { readTheme, themeOf, withFixtures } from "../helpers/engine/theme.js";

const RANGE = "@fluid { min: 20rem; max: 80rem; }";

/** A fluid range, and the former default type scale the text rows step through. */
const theme = withFixtures(["typography"], themeOf(RANGE));

/** A type ramp between two theme sizes, in the text family's default unit. */
const textRamp = (
	from: string,
	start: string,
	slope: string,
	to: string,
	unit: "vi" | "vw" = "vi",
) => `clamp(var(--text-${from}), ${ramp("text", unit, start, slope)}, var(--text-${to}))`;

/** A spacing ramp between `low` and `high`, in the spacing family's default unit. */
const spaceRamp = (
	low: string,
	start: string,
	slope: string,
	high: string,
	unit: "vi" | "vw" = "vw",
) => `clamp(${low}, ${ramp("spacing", unit, start, slope)}, ${high})`;

describe("text-fluid-*", () => {
	// Each class sets the ramped size, then its line height.
	const ramps: readonly (readonly [cls: string, fontSize: string, lineHeight: string])[] = [
		// A size ramps up from the size before it, and takes its own leading.
		["text-fluid-xs", textRamp("2xs", "0.625rem", "0.125rem", "xs"), "var(--text-xs-leading)"],
		["text-fluid-lg", textRamp("md", "1rem", "0.25rem", "lg"), "var(--text-lg-leading)"],
		["text-fluid-2xl", textRamp("xl", "1.5rem", "0.375rem", "2xl"), "var(--text-2xl-leading)"],
		// A display size (4xl and up) ramps from two sizes back.
		["text-fluid-4xl", textRamp("2xl", "1.875rem", "0.938rem", "4xl"), "var(--text-4xl-leading)"],
		["text-fluid-5xl", textRamp("3xl", "2.25rem", "1.25rem", "5xl"), "var(--text-5xl-leading)"],
		// A pair states both ends; the leading is the last size's.
		["text-fluid-sm/3xl", textRamp("sm", "0.875rem", "1.375rem", "3xl"), "var(--text-3xl-leading)"],
		// A descending pair ramps down, its clamp bounds still in order.
		["text-fluid-3xl/sm", textRamp("sm", "2.25rem", "-1.375rem", "3xl"), "var(--text-sm-leading)"],
		// A trailing segment the pair does not take is the line height.
		["text-fluid-lg/7", textRamp("md", "1rem", "0.25rem", "lg"), "1.75rem"],
		["text-fluid-sm/3xl/tight", textRamp("sm", "0.875rem", "1.375rem", "3xl"), "1.25"],
	];
	emits(
		ramps.map(
			([cls, fontSize, lineHeight]) =>
				[cls, { "font-size": fontSize, "line-height": lineHeight }] as const,
		),
		theme,
	);

	// The smallest size has no step below it: nothing, and RI-1502.
	emits([["text-fluid-2xs", null]], theme, { codes: ["RI-1502"] });

	// A trailing segment that is neither a size nor a leading resolves nothing.
	emits([["text-fluid-sm/nope", null]], theme);

	describe("a type ramp needs a range: with no @fluid, nothing", () => {
		emits([["text-fluid-lg", null]], withFixtures(["typography"]));
	});

	describe("against sizes a theme adds", () => {
		const custom = withFixtures(
			["typography"],
			themeOf(`${RANGE}\n@text { kilo: 1.375rem, 1.9; pixel: 20px, 28px; unique: 0.5rem, 1; }`),
		);

		// A custom size ramps from the closest smaller rem size.
		emits(
			[
				[
					"text-fluid-kilo",
					{
						"font-size": textRamp("lg", "1.25rem", "0.125rem", "kilo"),
						"line-height": "var(--text-kilo-leading)",
					},
				],
			],
			custom,
		);

		test.each([
			[
				"text-fluid-pixel",
				'[RI-1501] text-fluid-pixel requires a rem-based font size, but "20px" isn\'t in rem. Express the size in rem.',
			],
			[
				"text-fluid-unique",
				"[RI-1502] text-fluid-unique has no smaller size to interpolate from. Add a smaller step, or don't use fluid there.",
			],
		])("%s resolves to nothing, and says why", (cls, warning) => {
			expect(resolveClass(cls, custom)).toMatchObject({ decls: null, warnings: [warning] });
		});
	});

	describe("takes the unit from @fluid text, and its bounds from the text family's variables", () => {
		emits(
			[
				[
					"text-fluid-lg",
					{
						"font-size": textRamp("md", "1rem", "0.25rem", "lg", "vw"),
						"line-height": "var(--text-lg-leading)",
					},
				],
			],
			withFixtures(["typography"], themeOf("@fluid text { min: 24rem; max: 72rem; unit: vw; }")),
		);
	});
});

describe("fluid spacing", () => {
	emits(
		[
			// A step ramps from itself to twice itself; the range is read, never written in.
			["p-fluid-4", { padding: spaceRamp("1rem", "1rem", "1rem", "2rem") }],
			["p-fluid-8", { padding: spaceRamp("2rem", "2rem", "2rem", "4rem") }],
			["px-fluid-4", { "padding-inline": spaceRamp("1rem", "1rem", "1rem", "2rem") }],
			["px-fluid-8", { "padding-inline": spaceRamp("2rem", "2rem", "2rem", "4rem") }],
			["m-fluid-8", { margin: spaceRamp("2rem", "2rem", "2rem", "4rem") }],
			["mx-fluid-4", { "margin-inline": spaceRamp("1rem", "1rem", "1rem", "2rem") }],
			["mt-fluid-4", { "margin-block-start": spaceRamp("1rem", "1rem", "1rem", "2rem") }],
			["gap-fluid-6", { gap: spaceRamp("1.5rem", "1.5rem", "1.5rem", "3rem") }],
			["gap-x-fluid-6", { "column-gap": spaceRamp("1.5rem", "1.5rem", "1.5rem", "3rem") }],
			// A var() or arbitrary base ramps at run time, by the same multiplier.
			[
				"p-fluid-(--x)",
				{ padding: spaceRamp("var(--x)", "var(--x)", "calc(var(--x) * 1)", "calc(var(--x) * 2)") },
			],
			[
				"p-fluid-[10px]",
				{ padding: spaceRamp("10px", "10px", "calc(10px * 1)", "calc(10px * 2)") },
			],
			[
				"-m-fluid-(--x)",
				{
					margin: `calc(${spaceRamp("var(--x)", "var(--x)", "calc(var(--x) * 1)", "calc(var(--x) * 2)")} * -1)`,
				},
			],
			[
				"-m-fluid-[10px]",
				{ margin: `calc(${spaceRamp("10px", "10px", "calc(10px * 1)", "calc(10px * 2)")} * -1)` },
			],
			// A pair ramps between both stated steps; descending, the bounds stay in order.
			["p-fluid-4/8", { padding: spaceRamp("1rem", "1rem", "1rem", "2rem") }],
			["p-fluid-8/4", { padding: spaceRamp("1rem", "2rem", "-1rem", "2rem") }],
			// Zero is no step on its own, but it is an end of a pair.
			["gap-fluid-0/6", { gap: spaceRamp("0rem", "0rem", "1.5rem", "1.5rem") }],
			// An end known only at run time is ordered by CSS arithmetic.
			[
				"p-fluid-[0.5rem]/[3rem]",
				{
					padding: spaceRamp("min(0.5rem, 3rem)", "0.5rem", "(3rem - 0.5rem)", "max(0.5rem, 3rem)"),
				},
			],
			[
				"p-fluid-4/(--x)",
				{
					padding: spaceRamp(
						"min(1rem, var(--x))",
						"1rem",
						"(var(--x) - 1rem)",
						"max(1rem, var(--x))",
					),
				},
			],
			["-m-fluid-4/8", { margin: `calc(${spaceRamp("1rem", "1rem", "1rem", "2rem")} * -1)` }],
		],
		theme,
	);

	it("reads the range from its variables and never writes the bounds in", () => {
		const padding = declsOf("p-fluid-4", theme)?.padding;
		expect(padding).toContain("var(--fluid-spacing-min, var(--fluid-min))");
		expect(padding).not.toContain("20rem");
		expect(padding).not.toContain("80rem");
	});

	emits(
		[
			["p-fluid-0", null],
			["p-fluid-4/nope", null],
		],
		theme,
	);

	it("the parser cuts the fluid root before its value", () => {
		expect(parseUtility("px-fluid-8")).toMatchObject({ utility: "px-fluid", value: "8" });
		expect(parseUtility("p-fluid-(--x)")).toMatchObject({
			utility: "p-fluid",
			value: "[var(--x)]",
		});
		expect(parseUtility("-m-fluid-(--x)").negative).toBe(true);
		expect(parseUtility("-m-fluid-4/8").negative).toBe(true);
	});

	describe("takes the unit and multiplier from @fluid spacing", () => {
		emits(
			[["p-fluid-4", { padding: spaceRamp("1rem", "1rem", "0.5rem", "1.5rem", "vi") }]],
			themeOf("@fluid spacing { min: 24rem; max: 72rem; unit: vi; multiplier: 1.5; }"),
		);
	});

	describe("a run-time base ramps by the @fluid spacing multiplier", () => {
		emits(
			[
				[
					"p-fluid-(--x)",
					{
						padding: spaceRamp(
							"var(--x)",
							"var(--x)",
							"calc(var(--x) * 0.5)",
							"calc(var(--x) * 1.5)",
						),
					},
				],
			],
			themeOf(`${RANGE}\n@fluid spacing { multiplier: 1.5; }`),
		);
	});

	describe("writes the same ramp for every form, rounded once", () => {
		const tripled = `${RANGE}\n@fluid spacing { multiplier: 3; }`;
		emits(
			[
				["p-fluid-1_5", { padding: spaceRamp("0.375rem", "0.375rem", "0.75rem", "1.125rem") }],
				["p-fluid-8/4", { padding: spaceRamp("1rem", "2rem", "-1rem", "2rem") }],
				[
					"p-fluid-4/[3rem]",
					{ padding: spaceRamp("min(1rem, 3rem)", "1rem", "(3rem - 1rem)", "max(1rem, 3rem)") },
				],
				[
					"p-fluid-[10px]",
					{ padding: spaceRamp("10px", "10px", "calc(10px * 2)", "calc(10px * 3)") },
				],
			],
			themeOf(tripled),
		);
	});
});

/**
 * Every fluid family ramps across a range by one rule: type and spacing ramp
 * across a narrow one alike, and nothing ramps across an inverted one — a value
 * known only at run time included, which the forms written in CSS arithmetic
 * used to ramp across while the numeric forms and type refused it.
 */
describe("every fluid family ramps across a range by one rule", () => {
	const text = "@text { sm: 0.875rem, 1.25rem; lg: 1.125rem, 1.75rem; }";

	it("ramps spacing across a range under 1rem, as type does", () => {
		const narrow = themeOf(`${text}\n@fluid { min: 40rem; max: 40.5rem; }`);
		for (const cls of ["text-fluid-lg", "p-fluid-4", "p-fluid-4/8", "p-fluid-[10px]"]) {
			expect(declsOf(cls, narrow), cls).not.toBeNull();
		}
	});

	describe("ramps nothing across an inverted range", () => {
		// `@fluid` reports the range itself (RI-1024).
		const inverted = readTheme(`${text}\n@fluid { min: 80rem; max: 20rem; }`);
		it("which the theme reports", () => {
			expect(inverted.codes).toEqual(["RI-1024"]);
		});
		emits(
			[
				["text-fluid-lg", null],
				["p-fluid-4", null],
				["p-fluid-4/8", null],
				["p-fluid-[10px]", null],
				["p-fluid-(--x)", null],
				["p-fluid-4/[2rem]", null],
				["m-fluid-[1rem]/[2rem]", null],
			],
			inverted.theme,
		);
	});
});

describe("fluid range scopes", () => {
	const ranges = themeOf(
		`${RANGE}\n@fluid compact { min: 20rem; max: 48rem; }\n@fluid extra-wide { min: 48rem; max: 120rem; }`,
	);

	// A scope points its bounds at the range's variables; a range name may carry dashes.
	emits(
		["compact", "extra-wide"].map(
			(name) =>
				[
					`fluid-${name}`,
					{
						"--fluid-scope-min": `var(--fluid-${name}-min)`,
						"--fluid-scope-max": `var(--fluid-${name}-max)`,
					},
				] as const,
		),
		ranges,
	);

	it("a ramp reads the scope's bounds before the family's", () => {
		const padding = declsOf("p-fluid-4", ranges)?.padding;
		expect(padding).toBe(spaceRamp("1rem", "1rem", "1rem", "2rem"));
		expect(padding).toContain("var(--fluid-scope-min, var(--fluid-spacing-min, var(--fluid-min)))");
	});

	// A scope naming no range resolves nothing, and RI-1503.
	emits([["fluid-nope", null]], ranges, { codes: ["RI-1503"] });

	it("names the range it looked for, and how to declare one", () => {
		expect(resolveClass("fluid-nope", ranges).warnings).toEqual([
			'[RI-1503] fluid-nope: no @fluid range named "nope". Define one with @fluid nope { min: …; max: …; }.',
		]);
	});
});
