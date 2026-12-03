/**
 * One registration row per root (utilities/roots/): the dispatch reads each
 * root's resolvers off its row, the root vocabulary (vocabulary/roots.ts,
 * whose readers vocabulary/roots.test.ts holds) is generated from the rows, and
 * a row places each keyword it offers once — as a whole name the parser keeps
 * whole, or as a sample of an open value space it splits.
 */

import { describe, expect, test } from "vitest";
import { PREFIX_CLAIMS } from "../../src/merge/claim-tables.js";
import { PREFIX_DISPATCH } from "../../src/utilities/index.js";
import { ladderKeywords } from "../../src/utilities/ladder.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { ROOT_GROUPS, wholeNamesOf } from "../../src/utilities/roots/index.js";
import {
	colorOf,
	colorReading,
	ladderReading,
	ladderRows,
	settleRow,
} from "../../src/utilities/roots/types.js";
import { ROOTS } from "../../src/vocabulary/roots.js";
import { COLOR_OR_OWN_ROOTS } from "../../src/vocabulary/root-readings.js";
import { lookupStatic, STATIC_CLASS_NAMES } from "../../src/utilities/statics.js";
import { WHOLE_NAMES } from "../../src/vocabulary/whole-names.js";
import { resolveClass } from "../helpers/resolve.js";
import { everyLadder } from "../helpers/roots.js";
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
		const rows = ROOT_GROUPS.flatMap((row) => row.roots);
		expect([...PREFIX_DISPATCH.keys()]).toEqual(rows);
		expect(ROOTS).toEqual(rows);
	});

	test("every root `ri()` claims for is one the engine dispatches", () => {
		// The claim table is generated from the dispatch, so a key outside it is
		// a claim for a family the compiler has no resolver for.
		const dispatched = new Set(PREFIX_DISPATCH.keys());
		expect(Object.keys(PREFIX_CLAIMS).filter((root) => !dispatched.has(root))).toEqual([]);
	});

	test("the static lookup is asked once per root, first unless a row places it", () => {
		for (const [root, entries] of PREFIX_DISPATCH) {
			const statics = entries.filter(({ read }) => read === lookupStatic);
			expect(statics.length, root).toBe(1);
			expect(statics[0].at, root).toBe(root);
			// No static carries a sign, so the lookup never reads a signed class.
			expect(statics[0].signed, root).toBe(false);
		}
	});

	test("a longer root reads its first segment's resolvers after its own", () => {
		// `ring-offset-blue` is a ring colour when the theme names `offset-blue`:
		// the shorter root still reads a value the longer one declines.
		const entries = PREFIX_DISPATCH.get("ring-offset") ?? [];
		const roots = entries.map(({ at }) => at);
		expect(roots.indexOf("ring")).toBeGreaterThan(roots.lastIndexOf("ring-offset"));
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
		for (const root of ["border-spacing", "inset-shadow", "divide-x", "text-fluid", "col-span"]) {
			const entries = PREFIX_DISPATCH.get(root) ?? [];
			expect(
				entries.every(({ at }) => at === root),
				root,
			).toBe(true);
		}
	});

	test("read a ladder and a colour as readings that carry them, and many do", () => {
		// A ladder is named once, as the row's value space and its reading, and a
		// colour once, as its target and its reading: no row can place one it
		// does not state, or state one it does not read.
		const ladders = ROOT_GROUPS.filter((row) =>
			row.resolvers.some((reading) => typeof reading === "object" && "ladder" in reading),
		);
		expect(ladders.length).toBeGreaterThan(100);
		expect(ROOT_GROUPS.filter((row) => colorOf(row) !== null).length).toBeGreaterThan(15);
		// Every row that reads a colour offers the theme's colours.
		expect(
			ROOT_GROUPS.filter((row) => colorOf(row) !== null && !row.readsColor).map((r) => r.roots[0]),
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
		for (const name of WHOLE_NAMES) {
			expect(parseUtility(name), name).toMatchObject({ utility: name, value: null });
			expect(resolveClass(name).result, name).not.toBeNull();
		}
		// The walk stays meaningful: an empty set would pass vacuously.
		expect(WHOLE_NAMES.size).toBeGreaterThan(1000);
	});

	test("every row's whole names are whole names", () => {
		for (const row of ROOT_GROUPS) {
			for (const root of row.roots) {
				for (const value of [...row.whole, ...row.wholeByRoot]) {
					const name = value === "" ? root : `${root}-${value}`;
					expect(WHOLE_NAMES.has(name), name).toBe(true);
				}
			}
		}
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
		for (const [root, row] of everyLadder()) {
			for (const keyword of ladderKeywords(row)) {
				const name = keyword === "" ? root : `${root}-${keyword}`;
				expect(kept.has(name), name).toBe(true);
			}
		}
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
		for (const row of ROOT_GROUPS) {
			const whole = new Set([...row.whole, ...row.wholeByRoot]);
			for (const keyword of row.spec.keywords ?? []) {
				expect(
					whole.has(keyword) !== row.samples.includes(keyword),
					`${row.roots[0]}: "${keyword}" is whole or a sample, and not both`,
				).toBe(true);
			}
			expect(row.spec.keywords ?? []).toEqual(
				expect.arrayContaining([...row.whole, ...row.wholeByRoot, ...row.samples]),
			);
		}
		for (const name of ["blur-none", "shadow-initial", "bg-linear-to-r", "divide-x"]) {
			expect(wholeNamesOf("whole"), name).toContain(name);
		}
		// The root's to claim: a ring reads a colour first, so a theme colour
		// named `inset` makes the class a ring colour, which no fixed row can say.
		expect(wholeNamesOf("wholeByRoot")).toContain("ring-inset");
	});

	test("no custom functional root takes one", () => {
		// A keyword stays the built-in's on every root; a value is the project's.
		// Shadowing a built-in family is allowed, and RI-1032 says so; `bg-linear-to`
		// is a root of a family, not a family of its own.
		for (const [root, keyword, codes] of [
			["ring", "inset", ["RI-1032"]],
			["blur", "none", ["RI-1032"]],
			["m", "auto", ["RI-1032"]],
			["w", "full", ["RI-1032"]],
			["bg-linear-to", "r", []],
		] as const) {
			const read = readTheme(`@utility ${root}-* { --probe: var(--value); }`);
			expect(read.codes, root).toEqual(codes);
			const custom = read.theme;
			const name = `${root}-${keyword}`;
			expect(resolveClass(name, custom).order, name).not.toContain("--probe");
			expect(resolveClass(name, custom).decls, name).toEqual(resolveClass(name).decls);
			const emitted = (cls: string) => resolveClass(cls, custom).order;
			expect(emitted(`${root}-7`), `${root}-7`).toEqual(["--probe"]);
		}
	});

	test("a sample is one value of an open space, and the parser splits it", () => {
		// What may be split is a number, a percentage or a fraction — one of every
		// value its root reads — never a name: a name listed here would be a
		// keyword a custom functional root could take.
		for (const row of ROOT_GROUPS) {
			for (const keyword of row.samples) {
				expect(keyword, `${row.roots[0]}: "${keyword}"`).toMatch(/^\d+(?:%|\/\d+)?$/);
				for (const root of row.roots) {
					const name = `${root}-${keyword}`;
					expect(WHOLE_NAMES.has(name), name).toBe(false);
					expect(parseUtility(name), name).toMatchObject({ utility: root, value: keyword });
				}
			}
		}
	});
});

describe("the colour-or-width roots (vocabulary/root-readings.ts)", () => {
	// `ri()` reads a named value by the spec's `named` shape and the row by its
	// ladder's step, and both tell an arbitrary value apart by the spec's `own`:
	// the one fact the spec states that the row does not read from it is the
	// ladder's step, so it is held to the row here.
	test.each(Object.entries(COLOR_OR_OWN_ROOTS))("%s's row reads the spec", (root, spec) => {
		const group = ROOT_GROUPS.find((row) => row.roots.includes(root));
		expect(group, root).toBeDefined();
		if (group === undefined) return;
		expect(colorOf(group)?.own).toBe(spec.own);
		const ladders = group.resolvers.flatMap((reading) =>
			typeof reading === "object" && "ladder" in reading ? [reading.ladder] : [],
		);
		expect(ladders).toHaveLength(1);
		expect(spec.named === "integer" ? ladders[0].int : ladders[0].decimal).toBeDefined();
	});
});
