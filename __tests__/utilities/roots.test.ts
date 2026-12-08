/**
 * One registration row per root (utilities/roots/): the dispatch reads each
 * root's resolvers off its row, the root vocabulary (vocabulary/roots.ts,
 * whose readers vocabulary/roots.test.ts holds) is generated from the rows, and
 * a row places each keyword it offers once — as a whole name the parser keeps
 * whole, or as a sample of an open value space it splits.
 *
 * A rule over every root, row or name is read as a list of the members that
 * break it, so a regression names each one rather than the first.
 */

import { isDeepStrictEqual } from "node:util";
import { describe, expect, test } from "vitest";
import { PREFIX_CLAIMS } from "../../src/merge/claim-tables.js";
import { joinRoot } from "../../src/utilities/build.js";
import { PREFIX_DISPATCH } from "../../src/utilities/index.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { ROOT_GROUPS, wholeNamesOf } from "../../src/utilities/roots/index.js";
import {
	colorReading,
	ladderReading,
	ladderRows,
	STATIC,
	settleRow,
} from "../../src/utilities/roots/types.js";
import { ROOTS } from "../../src/vocabulary/roots.js";
import { COLOR_OR_OWN_ROOTS } from "../../src/vocabulary/own-value.js";
import { lookupStatic, STATIC_CLASS_NAMES } from "../../src/utilities/statics.js";
import { onceEach, staticTable } from "../../src/utilities/static-table.js";
import { single } from "../../src/utilities/result.js";
import { WHOLE_NAMES } from "../../src/vocabulary/whole-names.js";
import { riFor } from "../helpers/merge.js";
import { expectInOrder } from "../helpers/order.js";
import { resolveClass } from "../helpers/resolve.js";
import { everyLadder, ladderOf, rowOf } from "../helpers/roots.js";
import { offered } from "../helpers/offered.js";
import { emitted, faults, rows } from "../helpers/rows.js";
import { readTheme, withFixtures } from "../helpers/theme.js";

describe("the registration rows", () => {
	test("register every root once", () => {
		// The dispatch keeps one reading list per root, so a second row would
		// silently replace the first.
		const roots = ROOT_GROUPS.flatMap((row) => row.roots);
		expect(roots.filter((root, i) => roots.indexOf(root) !== i)).toEqual([]);
	});

	test("are the one list of roots: the vocabulary's, the dispatch's and the rows' are the same", () => {
		// A sweep over "every root" reads the dispatch's (sweep.ts); the vocabulary
		// is generated from the rows, so the three cannot drift apart unnoticed.
		const registered = ROOT_GROUPS.flatMap((row) => row.roots);
		expect([...PREFIX_DISPATCH.keys()]).toEqual(registered);
		expect(ROOTS).toEqual(registered);
	});

	test("every root `ri()` claims for is one the engine dispatches", () => {
		// The claim table is generated from the dispatch, so a key outside it is
		// a claim for a family the compiler has no resolver for.
		const dispatched = new Set(PREFIX_DISPATCH.keys());
		expect(Object.keys(PREFIX_CLAIMS).filter((root) => !dispatched.has(root))).toEqual([]);
	});

	test("the static lookup is asked once per root, first unless a row places it", () => {
		// No static carries a sign, so the lookup never reads a signed class.
		const asked = [...PREFIX_DISPATCH].map(([root, entries]) => [
			root,
			entries.filter(({ read }) => read === lookupStatic).map(({ at, signed }) => ({ at, signed })),
		]);
		expect(
			asked.filter(([root, statics]) => !isDeepStrictEqual(statics, [{ at: root, signed: false }])),
		).toEqual([]);
	});

	test("a longer root reads its first segment's resolvers after its own", () => {
		// `ring-offset-blue` is a ring colour when the theme names `offset-blue`:
		// the shorter root still reads a value the longer one declines.
		const roots = (PREFIX_DISPATCH.get("ring-offset") ?? []).map(({ at }) => at);
		expectInOrder([
			["ring-offset", roots.lastIndexOf("ring-offset")],
			["ring", roots.indexOf("ring")],
		]);
	});

	test("a row reads its first segment's row where it lists PARENT, and only there", () => {
		// The gradients ask the `bg` colour first, read against `bg`, once.
		const linear = PREFIX_DISPATCH.get("bg-linear") ?? [];
		expect(linear.map(({ at }) => at)).toEqual(["bg-linear", "bg", "bg", "bg-linear"]);
		// `bg`'s image and colour, each once and in its own order.
		const bg = (PREFIX_DISPATCH.get("bg") ?? []).map(({ read }) => read);
		expect(linear.slice(1, 3).map(({ read }) => read)).toEqual(bg.slice(0, 2));
		// The sign is the segment's to admit too: `-bg-linear-45` reads nothing of
		// `bg`, and a first segment's reading takes a `/modifier` with no value.
		expect(linear.slice(1, 3).map(({ signed, slashed }) => [signed, slashed])).toEqual([
			[false, true],
			[false, true],
		]);
		// Every other longer root reads its own row and nothing else: a fallback
		// from `border-spacing` onto `border` could only answer a theme colour
		// literally named `spacing-4`.
		const roots = ["border-spacing", "inset-shadow", "divide-x", "text-fluid", "col-span"];
		expect(
			roots.filter((root) => PREFIX_DISPATCH.get(root)?.every(({ at }) => at === root) !== true),
		).toEqual([]);
	});

	test("read a ladder and a colour as readings that carry them, and many do", () => {
		// A ladder is named once, as the row's value space and its reading, and a
		// colour once, as its target and its reading: no row can place one it
		// does not state, or state one it does not read.
		const laddered = new Set(everyLadder().map(([root]) => rowOf(root)));
		expect(laddered.size).toBeGreaterThan(100);
		expect(ROOT_GROUPS.filter((row) => row.color !== null).length).toBeGreaterThan(15);
		// Every row that reads a colour offers the theme's colours.
		expect(
			ROOT_GROUPS.filter((row) => row.color !== null && !row.readsColor).map((r) => r.roots[0]),
		).toEqual([]);
	});

	test("answer a value of their root, in every family", () => {
		// One class per family that is a root and a value (the whole names are
		// swept below), against the fixture scales the named values read.
		const theme = withFixtures(["scales", "typography"]);
		const classes = [
			"p-4",
			"px-2",
			"m-4",
			"gap-4",
			"inset-4",
			"top-4",
			"size-4",
			"text-lg",
			"font-bold",
			"leading-tight",
			"tracking-wide",
			"bg-paper",
			"text-theme-500",
			"border-theme-300",
			"outline-theme-500",
			"fill-theme-500",
			"stroke-theme-500",
			"z-10",
			"rounded-4",
			"opacity-50",
			"blur-md",
			"duration-300",
			"translate-x-4",
			"rotate-45",
			"scale-75",
			"animate-spin",
		];
		expect(classes.filter((cls) => resolveClass(cls, theme).result === null)).toEqual([]);
	});
});

describe("a row, settled", () => {
	const steps = { property: "a", keywords: { none: "none" }, int: "" };

	test("takes its kinds and the names its root claims off its ladder, unless it states the kinds", () => {
		const read = ladderReading(steps);
		expect(settleRow({ roots: ["a"], resolvers: [read] })).toEqual({
			roots: ["a"],
			resolvers: [read],
			// The static lookup asked first, and the ladder made a resolver.
			readings: [STATIC, expect.any(Function)],
			color: null,
			spec: { kinds: ["int"], keywords: ["none"] },
			whole: [],
			wholeByRoot: ["none"],
			samples: [],
			negates: false,
			bareModifier: false,
			valueModifier: false,
			readsColor: false,
		});
		expect(
			settleRow({ roots: ["a"], resolvers: [read], kinds: [], samples: ["1", "2"] }),
		).toMatchObject({ spec: { kinds: [], keywords: ["1", "2", "none"] }, samples: ["1", "2"] });
		expect(settleRow({ roots: ["a"], resolvers: [], kinds: [] }).spec).toEqual({ kinds: [] });
	});

	test("offers its whole names, samples, ladder keywords and claimed names, in that order, once each", () => {
		const row = settleRow({
			roots: ["a"],
			resolvers: [],
			space: { keywords: { none: "none", auto: "auto" } },
			kinds: [],
			whole: ["", "none"],
			samples: ["1"],
			claims: ["inset"],
		});
		expect(row.spec.keywords).toEqual(["", "none", "1", "auto", "inset"]);
		// A ladder keyword the row lists as whole is no longer its root's claim.
		expect(row.wholeByRoot).toEqual(["auto", "inset"]);
		expect(row.whole).toEqual(["", "none"]);
	});

	test("carries what its roots take: a sign, a modifier with no value, a modifier of its own", () => {
		const row = { roots: ["a"], resolvers: [], kinds: [] };
		expect(
			settleRow({ ...row, negates: true, bareModifier: true, valueModifier: true }),
		).toMatchObject({ negates: true, bareModifier: true, valueModifier: true });
	});

	test("reads a colour where its value space offers one, which a colour reading always does", () => {
		const row = { roots: ["a"], resolvers: [] };
		expect(settleRow({ ...row, kinds: ["color", "int"] }).readsColor).toBe(true);
		expect(settleRow({ ...row, kinds: ["int"] }).readsColor).toBe(false);
		const colored = settleRow({
			roots: ["a"],
			resolvers: [colorReading({ property: "color", own: "none" })],
			kinds: ["int"],
		});
		expect(colored).toMatchObject({ spec: { kinds: ["int", "color"] }, readsColor: true });
	});

	test("refuses a row the parser could read two ways, or not at all", () => {
		const read = ladderReading(steps);
		expect(() => settleRow({ roots: ["a"], resolvers: [] })).toThrow('"a" states no value space');
		expect(() => settleRow({ roots: ["a"], resolvers: [read, read] })).toThrow(
			'"a" reads a ladder twice.',
		);
		expect(() => settleRow({ roots: ["a"], resolvers: [read], space: steps })).toThrow(
			'"a" reads a ladder and states other steps.',
		);
		expect(() => settleRow({ roots: ["a"], resolvers: [read], negates: true })).toThrow(
			'"a" states its sign beside steps that state it.',
		);
		const stating = ladderReading({ ...steps, kinds: ["int"] });
		expect(() => settleRow({ roots: ["a"], resolvers: [stating], kinds: [] })).toThrow(
			'"a" states its kinds beside steps that state them.',
		);
	});

	test("refuses a static written twice, in one family's table or across two", () => {
		const twice = { root: "", property: "display", values: ["block"] };
		expect(() => staticTable([twice, twice])).toThrow('The static "block" is written twice.');
		expect(() => staticTable([twice], { block: single("display", "block") })).toThrow(
			'The static "block" is written twice.',
		);
		const block = staticTable([twice]);
		expect(() => onceEach([...Object.entries(block), ...Object.entries(block)])).toThrow(
			'The static "block" is written twice.',
		);
	});

	test("counts a whole name or a sample its steps state beside the row's own", () => {
		const row = settleRow({
			roots: ["a"],
			resolvers: [ladderReading({ property: "a", int: "", whole: ["x"], samples: ["1"] })],
			whole: ["y"],
			samples: ["2"],
		});
		expect(row).toMatchObject({ whole: ["x", "y"], samples: ["1", "2"] });
	});

	test("refuses a name placed twice", () => {
		expect(() =>
			settleRow({ roots: ["a"], resolvers: [ladderReading(steps)], samples: ["none"] }),
		).toThrow('"a" places "none" twice.');
		expect(() =>
			settleRow({ roots: ["a"], resolvers: [], kinds: [], whole: ["x"], samples: ["x"] }),
		).toThrow('"a" places "x" twice.');
		expect(() =>
			settleRow({ roots: ["a"], resolvers: [], kinds: [], whole: ["x"], claims: ["x"] }),
		).toThrow('"a" places "x" twice.');
	});

	test("a ladder row reads its value space off its ladder", () => {
		// What a root offers is stated on the ladder that reads it, so no second
		// table joins a root's samples to it by name.
		const [row] = ladderRows({ a: { property: "a", int: "", kinds: [], samples: ["1", "2"] } });
		expect(settleRow(row)).toMatchObject({
			roots: ["a"],
			spec: { kinds: [], keywords: ["1", "2"] },
			samples: ["1", "2"],
		});
		// A resolver's own steps are its value space, read by no ladder reading.
		expect(settleRow({ roots: ["b"], resolvers: [], space: steps })).toMatchObject({
			spec: { kinds: ["int"], keywords: ["none"] },
		});
	});
});

describe("the whole names", () => {
	test("the parser keeps every one whole, and a resolver answers it", () => {
		// Every whole name — the statics and every row's — against the shipped
		// defaults alone, so none of them leans on a fixture scale.
		const found = faults(WHOLE_NAMES, (name) => {
			const { utility, value } = parseUtility(name);
			if (utility !== name || value !== null) return `split as ${utility} + ${value}`;
			return resolveClass(name).result === null ? "resolves to nothing" : null;
		});
		expect(found).toEqual([]);
		// The walk stays meaningful: an empty set would pass vacuously.
		expect(WHOLE_NAMES.size).toBeGreaterThan(1000);
	});

	test("every row's whole names are whole names", () => {
		const named = ROOT_GROUPS.flatMap((row) =>
			row.roots.flatMap((root) =>
				[...row.whole, ...row.wholeByRoot].map((value) => joinRoot(root, value)),
			),
		);
		expect(named.filter((name) => !WHOLE_NAMES.has(name))).toEqual([]);
	});

	test("are the statics and the rows' whole names, and nothing else", () => {
		expect(new Set(WHOLE_NAMES)).toEqual(
			new Set([...STATIC_CLASS_NAMES, ...wholeNamesOf("whole"), ...wholeNamesOf("wholeByRoot")]),
		);
	});

	test("a ladder's keywords are whole names the root claims, in every family", () => {
		// Read off the ladders, so a keyword a table gains is kept whole the day
		// it resolves: a split `w-svw` or `m-auto` is one a custom `@utility w-*`
		// or `@utility m-*` could take from the built-in.
		// A keyword the row also lists as `whole` — a bare `border`, `ring` — is
		// kept whole with a claim row of its own instead.
		const byRoot = wholeNamesOf("wholeByRoot");
		const kept = new Set([...byRoot, ...wholeNamesOf("whole")]);
		const keywords = everyLadder().flatMap(([root, ladder]) =>
			[...Object.keys(ladder.keywords ?? {}), ...Object.keys(ladder.negatable ?? {})].map(
				(keyword) => joinRoot(root, keyword),
			),
		);
		expect(keywords.filter((name) => !kept.has(name))).toEqual([]);
		expect(byRoot).toContain("size-screen");
		expect(byRoot).not.toContain("size-lh");
		expect(byRoot).toContain("m-auto");
		expect(byRoot).toContain("translate-x-full");
	});

	test("every keyword a row offers is a whole name or a sample, and not both", () => {
		// A row places each keyword once, and offers what it placed: an offered
		// keyword that split (`ring-inset`, `blur-none`) would be one `@utility
		// ring-*` could take, and an offered reset `@utility backdrop-blur-*`
		// could not.
		const placed = ROOT_GROUPS.flatMap(({ roots: [root], whole, wholeByRoot, samples, spec }) => {
			const kept = new Set([...whole, ...wholeByRoot]);
			const offers = spec.keywords ?? [];
			return [...new Set([...offers, ...kept, ...samples])].map((keyword) => ({
				root,
				keyword,
				offered: offers.includes(keyword),
				whole: kept.has(keyword),
				sample: samples.includes(keyword),
			}));
		});
		const found = faults(
			placed,
			({ offered, whole, sample }) => {
				if (!offered) return "placed and not offered";
				return whole === sample ? "whole and a sample, or neither" : null;
			},
			({ root, keyword }) => `${root} "${keyword}"`,
		);
		expect(found).toEqual([]);
		expect(wholeNamesOf("whole")).toEqual(
			expect.arrayContaining(["blur-none", "shadow-initial", "bg-linear-to-r", "divide-x"]),
		);
		// The root's to claim: a ring reads a colour first, so a theme colour
		// named `inset` makes the class a ring colour, which no fixed row can say.
		expect(wholeNamesOf("wholeByRoot")).toContain("ring-inset");
	});

	describe("no custom functional root takes one", () => {
		// A keyword stays the built-in's on every root; a value is the project's.
		// Shadowing a built-in family is allowed, and RI-1032 says so; `bg-linear-to`
		// is a root of a family, not a family of its own.
		rows(
			{
				ring: ["inset", ["RI-1032"]],
				blur: ["none", ["RI-1032"]],
				m: ["auto", ["RI-1032"]],
				w: ["full", ["RI-1032"]],
				"bg-linear-to": ["r", []],
			},
			(root, [keyword, codes]) => {
				const read = readTheme(`@utility ${root}-* { --probe: var(--value); }`);
				expect(read.codes).toEqual(codes);
				const name = `${root}-${keyword}`;
				expect(emitted(name, read.theme)).toEqual(emitted(name));
				expect(emitted(`${root}-7`, read.theme)).toEqual([["--probe", "7"]]);
			},
		);
	});

	test("a sample is one value of an open space, and the parser splits it", () => {
		// What may be split is a number, a percentage or a fraction — one of every
		// value its root reads — never a name: a name listed here would be a
		// keyword a custom functional root could take.
		const sampled = ROOT_GROUPS.flatMap(({ roots, samples }) =>
			samples.flatMap((keyword) => roots.map((root) => ({ root, keyword }))),
		);
		const found = faults(
			sampled,
			({ root, keyword }) => {
				if (!/^\d+(?:%|\/\d+)?$/.test(keyword)) return `"${keyword}" is a name`;
				const name = `${root}-${keyword}`;
				if (WHOLE_NAMES.has(name)) return "is a whole name";
				const { utility, value } = parseUtility(name);
				return utility === root && value === keyword ? null : `split as ${utility} + ${value}`;
			},
			({ root, keyword }) => `${root}-${keyword}`,
		);
		expect(found).toEqual([]);
	});
});

/**
 * A width, grow or shrink step is its root's ladder's to read, the bare class
 * included (utilities/borders.ts, utilities/layout.ts): no static table
 * restates what the ladder writes, so `border-2` is split like `border-3` and
 * claimed by the root like every other width. What each step writes is its
 * family suite's.
 */
describe("a width, grow or shrink step", () => {
	/** The steps a static table used to hold beside the ladder. */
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

	test("is no static: the parser splits a step as it splits every other value of the root", () => {
		expect(LADDER_STEPS.filter((cls) => STATIC_CLASS_NAMES.includes(cls))).toEqual([]);
		expect(parseUtility("border-2")).toMatchObject({ utility: "border", value: "2" });
		expect(parseUtility("grow-0")).toMatchObject({ utility: "grow", value: "0" });
	});

	test("is answered by a custom root of the family, as every other step is", () => {
		const { theme, codes } = readTheme("@utility border-* { --w: var(--value); }");
		// The shadow is reported for the family, and every step of it is the body.
		expect(codes).toEqual(["RI-1032"]);
		expect(emitted("border-2", theme)).toEqual([["--w", "2"]]);
		expect(emitted("border-3", theme)).toEqual([["--w", "3"]]);
	});

	test("is still offered", () => {
		const { names } = offered();
		expect(LADDER_STEPS.filter((cls) => !names.has(cls))).toEqual([]);
	});

	test("is claimed as it was: a bare width conflicts with a numbered one, and not with a style", () => {
		const ri = riFor();
		expect(ri("border border-2")).toBe("border-2");
		expect(ri("border-t-4 border-t")).toBe("border-t");
		expect(ri("grow grow-0")).toBe("grow-0");
		expect(ri("shrink-0 shrink")).toBe("shrink");
		expect(ri("outline outline-2")).toBe("outline-2");
		expect(ri("outline-dashed outline")).toBe("outline-dashed outline");
		expect(ri("border-dashed border")).toBe("border-dashed border");
	});
});

describe("the colour-or-width roots (vocabulary/own-value.ts)", () => {
	// `ri()` reads a named value by the spec's `named` shape and the row by its
	// ladder's step, and both tell an arbitrary value apart by the spec's `own`:
	// the one fact the spec states that the row does not read from it is the
	// ladder's step, so it is held to the row here. A row reads one ladder at
	// most: settling one that reads two throws ("a row, settled", above).
	rows(COLOR_OR_OWN_ROOTS, (root, spec) => {
		expect(rowOf(root).color?.own).toBe(spec.own);
		const ladder = ladderOf(root);
		expect(spec.named === "integer" ? ladder.int : ladder.decimal).toBeDefined();
	});
});
