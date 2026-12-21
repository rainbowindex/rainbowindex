/**
 * The type of a class value (vocabulary/value-types.ts), which the resolvers
 * (through vocabulary/own-value.ts) and `ri()` both read, so a class the engine
 * compiles to one property is the class `ri()` claims that property for.
 *
 * - A named number is a number the way CSS writes one: no `Infinity`, no
 *   exponent, no hex — what `Number()` would also have accepted.
 * - On a family whose arbitrary value is either its own value or its colour,
 *   the value's type decides which, inferred the way Tailwind 4.3.3 infers it.
 *   The tables (tailwind-values.ts) were recorded from Tailwind 4.3.3's own
 *   compiler.
 *
 * This file holds the engine to Tailwind. `ri()` is held to the engine by
 * merge/merge-parity-props.test.ts, which sweeps every value of those tables
 * and every type hint, on every root; what is left here of `ri()` is the
 * merges a person writes.
 */

import { describe, expect, it, test } from "vitest";
import { ARBITRARY_TYPE_HINTS } from "../../src/vocabulary/arbitrary.js";
import type { NON_COLOR_TYPES } from "../../src/vocabulary/value-types.js";
import { cssWarnings } from "../helpers/kit/css-parse.js";
import { riFor } from "../helpers/engine/merge.js";
import { declsOf, resolveClass } from "../helpers/engine/resolve.js";
import { emits, emitted } from "../helpers/engine/emits.js";
import { presetTheme } from "../helpers/engine/shipped-styles.js";
import { themeOf } from "../helpers/engine/theme.js";
import {
	type Reading,
	TAILWIND_READS,
	TAILWIND_WIDTH,
	type WidthTypes,
} from "./tailwind-values.js";

/** The properties `cls` sets, in order, or none when it emits nothing. */
const propertiesOf = (cls: string, theme = THEME): string[] => [...resolveClass(cls, theme).order];

const THEME = themeOf(
	"@color { red: 0.2 25; }\n@shadow { md: 0 4px 6px rgb(0 0 0 / 0.1); }\n@text { lg: 1.125rem, 1.5; }",
);
const ri = riFor(THEME);

describe("a number is a number the way CSS writes one", () => {
	const theme = presetTheme("@fluid { min: 20rem; max: 80rem; }");

	emits(
		[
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
		].map((cls) => [cls, null] as const),
		theme,
	);

	test("the underscore decimal reads as the dot one, as it does on the spacing scale", () => {
		expect(declsOf("rotate-1_5", theme)).toEqual(declsOf("rotate-1.5", theme));
		expect(declsOf("rotate-1_5", theme)).toEqual({ rotate: "1.5deg" });
	});

	test.each([
		["rotate-45", "rotate", "45deg"],
		["from-50%", "--ri-gradient-from-position", "50%"],
		["mask-t-from-5.5%", "--ri-mask-top-from-position", "5.5%"],
	])("%s still compiles, writing %s first", (cls, property, value) => {
		expect(emitted(cls, theme)?.[0]).toEqual([property, value]);
	});
});

// ---------------------------------------------------------------------------
// A value of its own, or a colour
// ---------------------------------------------------------------------------

/** One column of a Tailwind table: how the family that reads by `key` reads each value. */
function column<K extends string>(
	table: Readonly<Record<string, Readonly<Record<K, Reading>>>>,
	key: K,
): Readonly<Record<string, Reading>> {
	return Object.fromEntries(Object.entries(table).map(([value, reads]) => [value, reads[key]]));
}

/**
 * A family that reads an arbitrary value two ways, and the property each reading
 * writes. The pair is what makes the reading observable: `text-[20px]` writes
 * `font-size` and `text-[red]` writes `color`, and no value writes both.
 */
interface Family {
	readonly root: string;
	/** The property the family's own value writes — its size, position, width or shadow. */
	readonly value: string;
	/** The property its color writes. */
	readonly color: string;
	/** How Tailwind 4.3.3 reads each unhinted value: a column of a table above. */
	readonly reads: Readonly<Record<string, Reading>>;
	/**
	 * The hints Tailwind 4.3.3 reads as the family's own value, sending every
	 * other one to the color — its own list for the family, which NON_COLOR_TYPES
	 * records. `undefined` for a shadow family: there every hint but `color` is
	 * the shadow.
	 */
	readonly types?: keyof typeof NON_COLOR_TYPES;
}

/** A width-or-colour family: its column is the one its type list names. */
const widthFamily = (root: string, value: string, color: string, types: WidthTypes): Family => ({
	root,
	value,
	color,
	types,
	reads: column(TAILWIND_WIDTH, types),
});

const FAMILIES: readonly Family[] = [
	widthFamily("border", "border-width", "border-color", "border"),
	widthFamily("border-t", "border-block-start-width", "border-block-start-color", "border"),
	widthFamily("border-x", "border-inline-width", "border-inline-color", "border"),
	widthFamily("border-s", "border-inline-start-width", "border-inline-start-color", "border"),
	widthFamily("outline", "outline-width", "outline-color", "outline"),
	widthFamily("stroke", "stroke-width", "stroke", "stroke"),
	widthFamily("decoration", "text-decoration-thickness", "text-decoration-color", "decoration"),
	{
		root: "text",
		value: "font-size",
		color: "color",
		reads: column(TAILWIND_READS, "size"),
		types: "text",
	},
	{
		root: "from",
		value: "--ri-gradient-from-position",
		color: "--ri-gradient-from",
		reads: column(TAILWIND_READS, "size"),
		types: "gradient-stop",
	},
	{
		root: "via",
		value: "--ri-gradient-via-position",
		color: "--ri-gradient-via",
		reads: column(TAILWIND_READS, "size"),
		types: "gradient-stop",
	},
	{
		root: "to",
		value: "--ri-gradient-to-position",
		color: "--ri-gradient-to",
		reads: column(TAILWIND_READS, "size"),
		types: "gradient-stop",
	},
	{
		root: "ring",
		value: "--ri-ring-shadow",
		color: "--ri-ring-color",
		reads: column(TAILWIND_READS, "width"),
		types: "ring",
	},
	{
		root: "inset-ring",
		value: "--ri-inset-ring-shadow",
		color: "--ri-inset-ring-color",
		reads: column(TAILWIND_READS, "width"),
		types: "ring",
	},
	{
		root: "ring-offset",
		value: "--ri-ring-offset-width",
		color: "--ri-ring-offset-color",
		reads: column(TAILWIND_READS, "width"),
		types: "ring",
	},
	{
		root: "shadow",
		value: "--ri-shadow",
		color: "--ri-shadow-color",
		reads: column(TAILWIND_READS, "shadow"),
	},
	{
		root: "inset-shadow",
		value: "--ri-inset-shadow",
		color: "--ri-inset-shadow-color",
		reads: column(TAILWIND_READS, "shadow"),
	},
	{
		root: "text-shadow",
		value: "text-shadow",
		color: "--ri-text-shadow-color",
		reads: column(TAILWIND_READS, "shadow"),
	},
	{
		root: "drop-shadow",
		value: "--ri-drop-shadow",
		color: "--ri-drop-shadow-color",
		reads: column(TAILWIND_READS, "shadow"),
	},
];

/** The family `root` names. */
function familyOf(root: string): Family {
	const family = FAMILIES.find((candidate) => candidate.root === root);
	if (family === undefined) throw new Error(`no family is rooted at ${root}`);
	return family;
}

/**
 * Where this engine reads a value differently, on purpose. A bare number is a
 * decoration's thickness, as `decoration-2` is; Tailwind writes it into
 * `text-decoration-color`.
 */
const DEVIATIONS: Readonly<Record<string, Reading>> = {
	"decoration-[2]": "v",
	"decoration-[1.5]": "v",
	"decoration-[0]": "v",
};

/** Which of the family's two properties `cls` writes, failing unless it writes exactly one. */
function readingOf(cls: string, family: Family): Reading {
	const properties = propertiesOf(cls);
	const value = properties.includes(family.value);
	const color = properties.includes(family.color);
	expect(
		[value, color],
		`${cls} must write exactly one of ${family.value} / ${family.color}, wrote [${properties.join(", ")}]`,
	).toEqual([!color, !value]);
	return value ? "v" : "c";
}

describe("an arbitrary value on a width-or-color family", () => {
	it("keeps a hint other than `color` on the width, and `color` on the color", () => {
		// `border-[length:1rem]` is the documented example; Tailwind sends a hint
		// its list does not name (`[number:2]`) to the color.
		for (const [root, value, reading] of [
			["border", "[number:2]", "v"],
			["outline", "[line-width:thin]", "v"],
			["stroke", "[any:2]", "v"],
			["border", "[color:2px]", "c"],
		]) {
			expect(readingOf(`${root}-${value}`, familyOf(root))).toBe(reading);
		}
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

	it("writes those widths as CSS that parses", () => {
		const css = BARE_WIDTHS.flatMap(([, decls]) => Object.entries(decls)).map(
			([property, value]) => `${property}: ${value}`,
		);
		expect(cssWarnings(`.a { ${css.join("; ")} }`)).toEqual([]);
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

describe("an arbitrary value on a value-or-color family", () => {
	describe.each(FAMILIES.map((family) => [family.root, family] as const))("%s", (root, family) => {
		test.each(Object.entries(family.reads))(
			`${root}-%s reads the way Tailwind reads it`,
			(value, reads) => {
				const cls = `${root}-${value}`;
				expect(propertiesOf(cls).length, `${cls} compiles to something`).toBeGreaterThan(0);
				expect(readingOf(cls, family)).toBe(DEVIATIONS[cls] ?? reads);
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
					if (propertiesOf(cls).length === 0) {
						wrong.push(`${cls} compiles to nothing`);
						continue;
					}
					const engine = readingOf(cls, family);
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
		expect(emitted(cls, THEME)?.[0]).toEqual([slot, color]);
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
	const ROOTS = ["bg", "accent", "caret", "fill", "placeholder", "divide"];

	// A plain length, or a hint that names no colour, is no colour.
	emits(
		ROOTS.flatMap((root) =>
			["[3px]", "[50%]", "[length:var(--x)]", "(length:--x)", "[-4vh]"].map(
				(value) => [`${root}-${value}`, null] as const,
			),
		),
	);

	it.each(ROOTS)("%s takes a colour in every spelling", (root) => {
		for (const value of ["[red]", "[#fff]", "[rgb(0_0_0)]", "[color:var(--x)]", "(--x)"]) {
			expect(declsOf(`${root}-${value}`), `${root}-${value}`).not.toBeNull();
		}
	});

	it("declines a non-color type", () => {
		// A hint naming no type at all asks for a reading nothing has.
		expect(declsOf("bg-[any:red]")).toBeNull();
		// And `color` is still the hint that forces one.
		expect(declsOf("bg-[color:red]")).toEqual({ "background-color": "red" });
	});

	emits([
		["bg-[url(/x.png)]", { "background-image": "url(/x.png)" }],
		["bg-[#aabbcc]", { "background-color": "#aabbcc" }],
	]);
});
