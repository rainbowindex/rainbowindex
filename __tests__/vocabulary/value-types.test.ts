/**
 * The type of a class value (vocabulary/value-types.ts), which the resolvers
 * (through vocabulary/own-value.ts) and `ri()` both read, so a class the engine
 * compiles to one property is the class `ri()` claims that property for.
 *
 * - A named number is a number the way CSS writes one: no `Infinity`, no
 *   exponent, no hex — what `Number()` would also have accepted.
 * - On a family whose arbitrary value is either its own value or its colour,
 *   the value's type decides which, inferred the way Tailwind 4.3.3 infers it.
 *   The tables below were recorded from Tailwind 4.3.3's own compiler.
 *
 * This file holds the engine to Tailwind. `ri()` is held to the engine by
 * merge/merge-parity-props.test.ts, which sweeps every value column here, and
 * every type hint, on every root; what is left here of `ri()` is the merges a
 * person writes.
 */

import { describe, expect, it, test } from "vitest";
import { ARBITRARY_TYPE_HINTS } from "../../src/vocabulary/arbitrary.js";
import type { NON_COLOR_TYPES } from "../../src/vocabulary/value-types.js";
import { cssWarnings } from "../helpers/css-parse.js";
import { riFor } from "../helpers/merge.js";
import { presetTheme } from "../helpers/preset.js";
import { declsOf, resolveClass } from "../helpers/resolve.js";
import { emits } from "../helpers/rows.js";
import { themeOf } from "../helpers/theme.js";

/** The properties `cls` sets, in order, or none when it emits nothing. */
const propertiesOf = (cls: string, theme = THEME): string[] => [...resolveClass(cls, theme).order];

const THEME = themeOf(
	"@color { red: 0.2 25; }\n@shadow { md: 0 4px 6px rgb(0 0 0 / 0.1); }\n@text { lg: 1.125rem, 1.5; }",
);
const ri = riFor(THEME);

describe("a number is a number the way CSS writes one", () => {
	const theme = presetTheme("@fluid { min: 20rem; max: 80rem; }");

	test.each([
		"rotate-Infinity",
		"rotate-1e2",
		"rotate-0x10",
		"-rotate--1",
		"scale-1e2",
		"scale-Infinity",
		"skew-x-0x10",
		"p-fluid-1e2",
		"from-1e2%",
		"from-0x10%",
		"from-%",
		"mask-t-from-%",
		"mask-t-from-1e2%",
	])("%s emits nothing", (cls) => {
		expect(resolveClass(cls, theme)).toMatchObject({ decls: null, warnings: [] });
	});

	test("the underscore decimal reads as the dot one, as it does on the spacing scale", () => {
		expect(declsOf("rotate-1_5", theme)).toEqual(declsOf("rotate-1.5", theme));
		expect(declsOf("rotate-1_5", theme)).toEqual({ rotate: "1.5deg" });
	});

	test.each([
		["rotate-45", "rotate", "45deg"],
		["from-50%", "--ri-gradient-from-position", "50%"],
		["mask-t-from-5.5%", "--ri-mask-top-from-position", "5.5%"],
	])("%s still compiles, writing %s first", (cls, property, value) => {
		const { order, decls } = resolveClass(cls, theme);
		expect(order[0]).toBe(property);
		expect(decls?.[property]).toBe(value);
	});
});

// ---------------------------------------------------------------------------
// A width or a colour
// ---------------------------------------------------------------------------

/** `width`, `color`, or null when the class emits nothing. */
type Side = "width" | "color" | null;

function sideOf(property: string): Side {
	if (/-(?:width|thickness)$/.test(property)) return "width";
	if (/-color$/.test(property) || property === "stroke") return "color";
	return null;
}

/** The one side a list of properties sets, or null when it sets none. */
function sideIn(properties: readonly string[], what: string): Side {
	const sides = new Set(properties.map(sideOf).filter(Boolean));
	expect(sides.size, `${what} sets one side`).toBeLessThanOrEqual(1);
	return [...sides][0] ?? null;
}

type WidthFamily = "border" | "outline" | "stroke" | "decoration";
type Inferred = "w" | "c";

/**
 * Tailwind 4.3.3, per value and family: `w` when the class sets the width, `c`
 * the colour. Every border side reads its value as `border` does.
 */
// biome-ignore format: a table reads as a table.
const TAILWIND_WIDTH: Readonly<Record<string, Readonly<Record<WidthFamily, Inferred>>>> = {
	"[2]":                       { border: "w", outline: "w", stroke: "w", decoration: "c" },
	"[1.5]":                     { border: "w", outline: "w", stroke: "w", decoration: "c" },
	"[0]":                       { border: "w", outline: "w", stroke: "w", decoration: "c" },
	"[2px]":                     { border: "w", outline: "w", stroke: "w", decoration: "w" },
	"[.5px]":                    { border: "w", outline: "w", stroke: "w", decoration: "w" },
	"[1px_2px]":                 { border: "w", outline: "c", stroke: "c", decoration: "c" },
	"[2px_thin]":                { border: "w", outline: "c", stroke: "c", decoration: "c" },
	"[thin]":                    { border: "w", outline: "c", stroke: "c", decoration: "c" },
	"[50%]":                     { border: "c", outline: "w", stroke: "w", decoration: "w" },
	"[calc(1px*2)]":             { border: "w", outline: "w", stroke: "w", decoration: "w" },
	"[min(1px,2px)]":            { border: "w", outline: "w", stroke: "w", decoration: "w" },
	"[10deg]":                   { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[url(/a.png)]":             { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[red]":                     { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[currentcolor]":            { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[#fff]":                    { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[rgb(calc(255*1)_0_0)]":    { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[light-dark(white,black)]": { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[var(--x)]":                { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"(--x)":                     { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[1px_solid_red]":           { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[0_0_2px_#fff]":            { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[length:var(--x)]":         { border: "w", outline: "w", stroke: "w", decoration: "w" },
	"(length:--x)":              { border: "w", outline: "w", stroke: "w", decoration: "w" },
	"[color:var(--x)]":          { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"(color:--x)":               { border: "c", outline: "c", stroke: "c", decoration: "c" },
};

/** Each width-or-colour root, and the family whose reading it shares. */
const WIDTH_ROOTS: ReadonlyArray<readonly [root: string, family: WidthFamily]> = [
	["border", "border"],
	["border-t", "border"],
	["border-x", "border"],
	["border-s", "border"],
	["outline", "outline"],
	["stroke", "stroke"],
	["decoration", "decoration"],
];

/**
 * Where this engine reads a value differently, on purpose. A bare number is a
 * decoration's thickness, as `decoration-2` is; Tailwind writes it into
 * `text-decoration-color`.
 */
const DEVIATIONS: Readonly<Record<string, Side>> = {
	"decoration-[2]": "width",
	"decoration-[1.5]": "width",
	"decoration-[0]": "width",
};

describe("an arbitrary value on a width-or-color family", () => {
	describe.each(WIDTH_ROOTS)("%s", (root, family) => {
		test.each(Object.entries(TAILWIND_WIDTH))(
			`${root}-%s sets the side Tailwind infers`,
			(value, inferred) => {
				const cls = `${root}-${value}`;
				const expected: Side = DEVIATIONS[cls] ?? (inferred[family] === "w" ? "width" : "color");
				expect(sideIn(propertiesOf(cls), `${cls} in the engine`), cls).toBe(expected);
			},
		);
	});

	it("keeps a hint other than `color` on the width, and `color` on the color", () => {
		// `border-[length:1rem]` is the documented example; Tailwind sends a hint
		// its list does not name (`[number:2]`) to the color.
		for (const cls of ["border-[number:2]", "outline-[line-width:thin]", "stroke-[any:2]"]) {
			expect(sideIn(propertiesOf(cls), cls), cls).toBe("width");
		}
		expect(sideIn(propertiesOf("border-[color:2px]"), "border-[color:2px]")).toBe("color");
	});

	// A bare number compiles to the width Tailwind writes.
	const BARE_WIDTHS: ReadonlyArray<readonly [string, Readonly<Record<string, string>>]> = [
		["border-[2]", { "border-width": "2" }],
		["border-[1.5]", { "border-width": "1.5" }],
		["border-[calc(1px*2)]", { "border-width": "calc(1px * 2)" }],
		["outline-[2]", { "outline-style": "var(--ri-outline-style, solid)", "outline-width": "2" }],
		["stroke-[1.5]", { "stroke-width": "1.5" }],
	];
	emits(BARE_WIDTHS, THEME);

	it("writes those widths as CSS that parses, and keeps a url on the color", () => {
		const css = BARE_WIDTHS.flatMap(([, decls]) => Object.entries(decls)).map(
			([property, value]) => `${property}: ${value}`,
		);
		expect(cssWarnings(`.a { ${css.join("; ")} }`)).toEqual([]);
		// `border-[url(…)]` is no width, so it stays the color.
		expect(sideIn(propertiesOf("border-[url(/a.png)]"), "border-[url(/a.png)]")).toBe("color");
	});

	it("merges the width with the width and the color with the color", () => {
		expect(ri("border-4 border-[2]")).toBe("border-[2]");
		expect(ri("border-red-500 border-[2]")).toBe("border-red-500 border-[2]");
		expect(ri("border-red-500 border-[url(/a.png)]")).toBe("border-[url(/a.png)]");
		expect(ri("stroke-2 stroke-[1.5]")).toBe("stroke-[1.5]");
		expect(ri("outline-red-500 outline-[red]")).toBe("outline-[red]");
		expect(ri("decoration-red-500 decoration-[red]")).toBe("decoration-[red]");
	});
});

/**
 * A shadow value is the color only when it starts like one, so a multi-part
 * shadow is the shadow, in the engine and in `ri()` alike.
 */
describe("an arbitrary value on a shadow family", () => {
	it.each([
		["shadow-[0_0_2px_#fff]", ["--ri-shadow", "box-shadow"]],
		["shadow-[#fff]", ["--ri-shadow-color"]],
		["inset-shadow-[inset_0_0_2px_#fff]", ["--ri-inset-shadow", "box-shadow"]],
		["text-shadow-[0_0_2px_#fff]", ["text-shadow"]],
		["drop-shadow-[0_0_2px_#fff]", ["--ri-drop-shadow", "filter"]],
		// A ring is not a shadow family: its own value is a width, so a whole
		// shadow is no ring width and reads as the ring color, as it does in
		// Tailwind. `shadow-[…]` is how a shadow of one's own is written.
		["ring-[0_0_2px_#fff]", ["--ri-ring-color"]],
	])("%s writes the shadow or its colour, as it starts", (cls, properties) => {
		expect(propertiesOf(cls)).toEqual(properties);
	});

	it("merges a multi-part shadow as a shadow", () => {
		expect(ri("shadow-md shadow-[0_0_2px_#fff]")).toBe("shadow-[0_0_2px_#fff]");
		expect(ri("shadow-red-500 shadow-[0_0_2px_#fff]")).toBe("shadow-red-500 shadow-[0_0_2px_#fff]");
		expect(ri("shadow-[0_0_2px_#fff] shadow-[#000]")).toBe("shadow-[0_0_2px_#fff] shadow-[#000]");
	});
});

describe("a text value hinted as a length", () => {
	it("is a font size and nothing else, in both spellings", () => {
		// `text-(length:--x)` is a row of the value-or-color table below.
		expect(declsOf("text-[length:var(--x)]", THEME)).toEqual({ "font-size": "var(--x)" });
		// An arbitrary length carries no line-height, so it cannot dominate a
		// theme size that sets one. Both classes stay, and the arbitrary rule —
		// which sorts after `.text-lg` either way — gives the size while
		// `text-lg` still gives the leading its rule sets.
		expect(ri("text-lg text-(length:--x)")).toBe("text-lg text-(length:--x)");
		expect(ri("text-red-500 text-(length:--x)")).toBe("text-red-500 text-(length:--x)");
		// With a `/line-height` modifier it does set both, and then it does dominate.
		expect(ri("text-lg text-(length:--x)/7")).toBe("text-(length:--x)/7");
	});
});

// ---------------------------------------------------------------------------
// The whole value-or-color surface, swept
// ---------------------------------------------------------------------------

/**
 * How Tailwind 4.3.3 reads an unhinted arbitrary value on a family with a
 * value of its own beside its colour — one of three rules:
 *
 * - `size`: text and the gradient stops take a length or a percentage;
 * - `width`: the ring families take a length only, so `[50%]` and `[0]` are
 *   the color;
 * - `shadow`: the shadow families have no type to infer — their value is a
 *   whole shadow — so only a value that reads as a color is the color.
 */
type ValueRule = "size" | "width" | "shadow";

/**
 * A family that reads an arbitrary value two ways, and the property each reading
 * writes. The pair is what makes the reading observable: `text-[20px]` writes
 * `font-size` and `text-[red]` writes `color`, and no value writes both.
 */
interface Family {
	readonly root: string;
	readonly rule: ValueRule;
	/** The property the family's own value writes — its size, position or width. */
	readonly value: string;
	/** The property its color writes. */
	readonly color: string;
	/**
	 * The hints Tailwind 4.3.3 reads as the family's own value, sending every
	 * other one to the color — its own list for the family, which NON_COLOR_TYPES
	 * records. `undefined` for a shadow family: there every hint but `color` is
	 * the shadow.
	 */
	readonly types?: keyof typeof NON_COLOR_TYPES;
}

const FAMILIES: readonly Family[] = [
	{ root: "text", rule: "size", value: "font-size", color: "color", types: "text" },
	{
		root: "from",
		rule: "size",
		value: "--ri-gradient-from-position",
		color: "--ri-gradient-from",
		types: "gradient-stop",
	},
	{
		root: "via",
		rule: "size",
		value: "--ri-gradient-via-position",
		color: "--ri-gradient-via",
		types: "gradient-stop",
	},
	{
		root: "to",
		rule: "size",
		value: "--ri-gradient-to-position",
		color: "--ri-gradient-to",
		types: "gradient-stop",
	},
	{
		root: "ring",
		rule: "width",
		value: "--ri-ring-shadow",
		color: "--ri-ring-color",
		types: "ring",
	},
	{
		root: "inset-ring",
		rule: "width",
		value: "--ri-inset-ring-shadow",
		color: "--ri-inset-ring-color",
		types: "ring",
	},
	{
		root: "ring-offset",
		rule: "width",
		value: "--ri-ring-offset-width",
		color: "--ri-ring-offset-color",
		types: "ring",
	},
	{ root: "shadow", rule: "shadow", value: "--ri-shadow", color: "--ri-shadow-color" },
	{
		root: "inset-shadow",
		rule: "shadow",
		value: "--ri-inset-shadow",
		color: "--ri-inset-shadow-color",
	},
	{ root: "text-shadow", rule: "shadow", value: "text-shadow", color: "--ri-text-shadow-color" },
	{
		root: "drop-shadow",
		rule: "shadow",
		value: "--ri-drop-shadow",
		color: "--ri-drop-shadow-color",
	},
];

type Reading = "v" | "c";

/**
 * Tailwind 4.3.3, per value and rule: `v` when the class writes the family's
 * own value, `c` when it writes the color. Recorded cell by cell from
 * Tailwind's own compiler, for every family under each rule. `[canvas]` is
 * here because a system color is a bare name too, the kind a color list is easy
 * to leave out.
 */
// biome-ignore format: a table reads as a table.
const TAILWIND_READS: Readonly<Record<string, Readonly<Record<ValueRule, Reading>>>> = {
	"[2]":                       { size: "c", width: "c", shadow: "v" },
	"[0]":                       { size: "c", width: "c", shadow: "v" },
	"[2px]":                     { size: "v", width: "v", shadow: "v" },
	"[50%]":                     { size: "v", width: "c", shadow: "v" },
	"[calc(1px*2)]":             { size: "v", width: "v", shadow: "v" },
	"[10deg]":                   { size: "c", width: "c", shadow: "v" },
	"[1px_2px]":                 { size: "c", width: "c", shadow: "v" },
	"[thin]":                    { size: "c", width: "c", shadow: "v" },
	"[url(/a.png)]":             { size: "c", width: "c", shadow: "v" },
	"[red]":                     { size: "c", width: "c", shadow: "c" },
	"[currentcolor]":            { size: "c", width: "c", shadow: "c" },
	"[transparent]":             { size: "c", width: "c", shadow: "c" },
	"[tomato]":                  { size: "c", width: "c", shadow: "c" },
	"[canvas]":                  { size: "c", width: "c", shadow: "c" },
	"[#fff]":                    { size: "c", width: "c", shadow: "c" },
	"[rgb(0_0_0)]":              { size: "c", width: "c", shadow: "c" },
	"[light-dark(white,black)]": { size: "c", width: "c", shadow: "c" },
	"[var(--x)]":                { size: "c", width: "c", shadow: "v" },
	"(--x)":                     { size: "c", width: "c", shadow: "v" },
	"[1px_solid_red]":           { size: "c", width: "c", shadow: "v" },
	"[0_0_2px_#fff]":            { size: "c", width: "c", shadow: "v" },
	"[0_0_2px_red]":             { size: "c", width: "c", shadow: "v" },
};

/** Which of the family's two properties this set of properties writes. */
function readingIn(properties: readonly string[], family: Family, from: string): Reading {
	const value = properties.includes(family.value);
	const color = properties.includes(family.color);
	expect(
		[value, color],
		`${from} must write exactly one of ${family.value} / ${family.color}, wrote [${properties.join(", ")}]`,
	).toEqual([!color, !value]);
	return value ? "v" : "c";
}

describe("an arbitrary value on a value-or-color family", () => {
	describe.each(FAMILIES.map((family) => [family.root, family] as const))("%s", (root, family) => {
		test.each(Object.entries(TAILWIND_READS))(
			`${root}-%s reads the way Tailwind reads it`,
			(value, reads) => {
				const cls = `${root}-${value}`;
				const emitted = propertiesOf(cls);
				expect(emitted.length, `${cls} compiles to something`).toBeGreaterThan(0);
				expect(readingIn(emitted, family, `${cls} in the engine`)).toBe(reads[family.rule]);
			},
		);
	});

	/**
	 * The whole hinted surface: every hint the grammar has (ARBITRARY_TYPE_HINTS),
	 * in both spellings, on every family here.
	 *
	 * RI's rule is one sentence and docs/class-syntax.md states it: `color` names
	 * the family's color and every other hint names the family's own value, on
	 * every family and in every spelling. Tailwind 4.3.3's rule is a list per
	 * family — the list NON_COLOR_TYPES records for the unhinted inference — and
	 * it sends a hint outside that list to the color instead. So the deviation is
	 * a rule, held here over every cell rather than listed cell by cell: a family
	 * that stops applying RI's rule fails the sweep.
	 */
	const hintSpellings = (root: string, hint: string) => [
		`${root}-[${hint}:var(--x)]`,
		`${root}-(${hint}:--x)`,
	];

	it.each(FAMILIES.map((family) => [family.root, family] as const))(
		"%s reads `color` as its color and every other hint as its own value",
		(_root, family) => {
			const wrong: string[] = [];
			for (const hint of ARBITRARY_TYPE_HINTS) {
				for (const cls of hintSpellings(family.root, hint)) {
					const expected = hint === "color" ? "c" : "v";
					const emitted = propertiesOf(cls);
					if (emitted.length === 0) {
						wrong.push(`${cls} compiles to nothing`);
						continue;
					}
					const engine = readingIn(emitted, family, `${cls} in the engine`);
					if (engine !== expected) wrong.push(`${cls} engine=${engine} want=${expected}`);
				}
			}
			expect(wrong).toEqual([]);
		},
	);

	// The classes a person writes, and the one declaration each has to produce.
	emits(
		[
			["text-(--x)", { color: "var(--x)" }],
			["text-[var(--x)]", { color: "var(--x)" }],
			["text-(color:--x)", { color: "var(--x)" }],
			["text-(length:--x)", { "font-size": "var(--x)" }],
			["text-[red]", { color: "red" }],
			["text-[currentcolor]", { color: "currentcolor" }],
			["ring-(--x)", { "--ri-ring-color": "var(--x)" }],
			["inset-ring-(--x)", { "--ri-inset-ring-color": "var(--x)" }],
			["ring-offset-(--x)", { "--ri-ring-offset-color": "var(--x)" }],
			// The four shadow families multiply their colour by the family's alpha
			// slot, which is where a size class's `/alpha` lands (utilities/effects/shadow-slots.ts).
			// The rings do not: a ring width bakes no colour, so there is no size alpha
			// for a ring colour to read — the split Tailwind 4.3.3 makes too.
			[
				"shadow-[red]",
				{
					"--ri-shadow-color": "color-mix(in oklab, red var(--ri-shadow-alpha, 100%), transparent)",
				},
			],
			[
				"inset-shadow-[red]",
				{
					"--ri-inset-shadow-color":
						"color-mix(in oklab, red var(--ri-inset-shadow-alpha, 100%), transparent)",
				},
			],
			[
				"text-shadow-[red]",
				{
					"--ri-text-shadow-color":
						"color-mix(in oklab, red var(--ri-text-shadow-alpha, 100%), transparent)",
				},
			],
			[
				"drop-shadow-[red]",
				{
					"--ri-drop-shadow-color":
						"color-mix(in oklab, red var(--ri-drop-shadow-alpha, 100%), transparent)",
				},
			],
		],
		THEME,
	);

	test.each([
		["from-(--x)", "--ri-gradient-from", "var(--x)"],
		["via-[red]", "--ri-gradient-via", "red"],
		["to-[tomato]", "--ri-gradient-to", "tomato"],
	])("%s is the stop colour, not its position, with the stop list after it", (cls, slot, color) => {
		const { order, decls } = resolveClass(cls, THEME);
		expect(order[0]).toBe(slot);
		expect(decls?.[slot]).toBe(color);
	});

	it("reads /modifier on an untyped custom property as the color's alpha, in both spellings", () => {
		expect(declsOf("text-(--x)/50", THEME)).toEqual({
			color: "color-mix(in oklab, var(--x) 50%, transparent)",
		});
		expect(declsOf("text-[var(--x)]/50", THEME)).toEqual(declsOf("text-(--x)/50", THEME));
		// The hinted spelling keeps its line-height modifier.
		expect(declsOf("text-(length:--x)/7", THEME)).toEqual({
			"font-size": "var(--x)",
			"line-height": "calc(7 * var(--spacing))",
		});
	});

	it("merges the color with the color and the value with the value", () => {
		expect(ri("text-lg text-(--x)")).toBe("text-lg text-(--x)");
		expect(ri("text-red-500 text-(--x)")).toBe("text-(--x)");
		// An arbitrary length, a font size alone, keeps the theme size that also
		// sets a line-height ("a text value hinted as a length", above).
		expect(ri("from-red-500 from-(--x)")).toBe("from-(--x)");
		expect(ri("from-50% from-(--x)")).toBe("from-50% from-(--x)");
		expect(ri("ring-2 ring-(--x)")).toBe("ring-2 ring-(--x)");
		expect(ri("ring-red-500 ring-(--x)")).toBe("ring-(--x)");
		expect(ri("ring-offset-2 ring-offset-(--x)")).toBe("ring-offset-2 ring-offset-(--x)");
		expect(ri("shadow-md shadow-[red]")).toBe("shadow-md shadow-[red]");
		expect(ri("shadow-red-500 shadow-[red]")).toBe("shadow-[red]");
	});

	/**
	 * `text-[red]` has to produce CSS a browser accepts, which `font-size: red`
	 * never was. Only the values that are real CSS colors are checked —
	 * `text-[2]` and `text-[url(…)]` read as the color to match Tailwind and are
	 * invalid there too.
	 */
	it("compiles a name, a system color and currentcolor to CSS that parses", () => {
		const values = [
			"[red]",
			"[currentcolor]",
			"[transparent]",
			"[tomato]",
			"[canvas]",
			"[#fff]",
			"[rgb(0_0_0)]",
			"[light-dark(white,black)]",
			"[var(--x)]",
			"(--x)",
		];
		const rules = values.map((value, i) => {
			const decls = declsOf(`text-${value}`, THEME);
			expect(Object.keys(decls ?? {}), `text-${value}`).toEqual(["color"]);
			return `.c${i} { color: ${decls?.color} }`;
		});
		expect(cssWarnings(rules.join("\n"))).toEqual([]);
	});
});

/**
 * The color-only families — `bg`, `accent`, `caret`, `fill`, `placeholder`,
 * `divide` — have no value of their own, so the split above does not apply to
 * them: they take everything that is not ruled out as a color, which is how
 * `bg-(--brand)` and `bg-[calc(…)]` reach one, and claim nothing for a value
 * they decline. A bracket on `bg-` that is an image is the background image.
 */
describe("the color-only families", () => {
	it.each(["bg", "accent", "caret", "fill", "placeholder", "divide"])(
		"%s declines a plain length or a non-color hint",
		(root) => {
			for (const value of ["[3px]", "[50%]", "[length:var(--x)]", "(length:--x)", "[-4vh]"]) {
				expect(resolveClass(`${root}-${value}`), `${root}-${value}`).toMatchObject({
					decls: null,
					warnings: [],
				});
			}
			for (const value of ["[red]", "[#fff]", "[rgb(0_0_0)]", "[color:var(--x)]", "(--x)"]) {
				expect(declsOf(`${root}-${value}`), `${root}-${value}`).not.toBeNull();
			}
		},
	);

	it("declines a non-color type", () => {
		// A hint naming no type at all asks for a reading nothing has: one gate in
		// resolveUtility, held over every root in utilities/arbitrary.test.ts
		// ("what no root reads").
		expect(declsOf("bg-[any:red]")).toBeNull();
		// And `color` is still the hint that forces one.
		expect(declsOf("bg-[color:red]")).toEqual({ "background-color": "red" });
	});

	emits([
		["bg-[url(/x.png)]", { "background-image": "url(/x.png)" }],
		["bg-[#aabbcc]", { "background-color": "#aabbcc" }],
	]);
});
