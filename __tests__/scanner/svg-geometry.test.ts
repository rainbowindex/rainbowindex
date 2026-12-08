import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
	buildClasses,
	candidatesOf,
	expectReading,
	PATH_DATA,
	type ReadingRow,
	readFile,
} from "../helpers/candidates.js";
import { expectLinear } from "../helpers/linear.js";
import { rows } from "../helpers/rows.js";

// ---------------------------------------------------------------------------
// SVG geometry attributes are not class lists
// ---------------------------------------------------------------------------
// The token grammar reads SVG path data as hundreds of digit fragments, so the
// scan blanks a start tag's geometry (scanner/svg-geometry.ts) before reading.
// Raising the line-length guard from 2,000 to 10,000 let an inline icon's
// `d="…"` lines, thousands of characters each, reach the whole-file scan, where
// SVG path data tokenizes into hundreds of digit fragments. They match no
// utility and carry the "plain" origin editors skip, so nothing rendered
// wrong; each one just cost a compile lookup and a cache entry on every build
// of every file with an inline icon.

const LOGO_TSX = readFileSync(join(import.meta.dirname, "fixtures/logo.tsx.txt"), "utf8");

/** The fragment the token grammar carves out of {@link PATH_DATA} when it is not blanked. */
const FRAGMENT = PATH_DATA.slice(PATH_DATA.indexOf(",") + 1);

/** The most candidates the logo may give: its literals and attributes, none of its identifiers. */
const LOGO_CANDIDATES = 45;

/**
 * The words the logo's path data holds, cut where a class list is cut — at
 * commas and whitespace — from each `d="…"` the fixture has: what the scan
 * would read as candidates if it did not blank them. The viewBox's numbers are
 * the deliberate exception: they predate the regression and cost three
 * entries, not hundreds.
 */
const LOGO_FRAGMENTS: ReadonlySet<string> = (() => {
	const viewBox = (/viewBox="([^"]*)"/.exec(LOGO_TSX)?.[1] ?? "").split(" ");
	const words = [...LOGO_TSX.matchAll(/\sd="([^"]*)"/g)].flatMap(([, d]) => d.split(/[\s,]+/));
	return new Set(words.filter((word) => word !== "" && !viewBox.includes(word)));
})();

describe("inline SVG path data", () => {
	const input = { path: "/tmp/src/components/icons/logo.tsx", content: LOGO_TSX };

	test("does not inflate the candidate count", () => {
		const candidates = candidatesOf(input);
		// The upper bound is what matters: unblanked, the file gives hundreds.
		expect(candidates.length).toBeGreaterThan(15);
		expect(candidates.length).toBeLessThan(LOGO_CANDIDATES);
	});

	test("is what the scan tears into fragments where nothing blanks it", () => {
		// The same file with each `d` renamed `data-d`, an attribute that draws
		// nothing: its path data is read, and more of its fragments come out than
		// the logo may give in all. A scan that stopped blanking would give these.
		const content = LOGO_TSX.replaceAll(/(\s)d="/g, '$1data-d="');
		const values = candidatesOf({ ...input, content }).map((candidate) => candidate.value);
		expect(values.filter((value) => LOGO_FRAGMENTS.has(value)).length).toBeGreaterThan(
			LOGO_CANDIDATES,
		);
	});

	test("emits no path-data fragments", () => {
		const values = candidatesOf(input).map((candidate) => candidate.value);
		expect(values.filter((value) => LOGO_FRAGMENTS.has(value))).toEqual([]);
		// No candidate may be a bare number sequence carved out of path data.
		const numeric = values.filter((value) => /^[\d.]+[-,]/.test(value));
		expect(numeric).toEqual([]);
	});

	test("keeps every real class in the file", () => {
		expectReading({
			...input,
			values: {
				"fill-[#222]": "read",
				"fill-[#fff]": "read",
				"fill-foreground": "read",
				"fill-accent": "read",
			},
		});
	});
});

describe("blanking preserves the rest of the grammar", () => {
	// Every value shape the mask could plausibly break, on a line that also
	// carries path data — negatives, fractions, decimals, arbitrary values,
	// variants, and arbitrary properties.
	const CLASSES = [
		"-mt-4",
		"w-1/2",
		"p-1.5",
		"hover:-inset-2.5",
		"[color:red]",
		"2xl:gap-0.5",
		"mask-[url(#a)]",
		"bg-[url('a_b')]",
	];
	/** Each of `classes` read, with any origin, and `FRAGMENT` absent: the geometry blanked. */
	const blanked = (...classes: string[]) => ({
		...Object.fromEntries(classes.map((cls) => [cls, "read" as const])),
		[FRAGMENT]: "absent" as const,
	});

	rows<ReadingRow>(
		{
			"real classes survive alongside a masked d attribute": {
				path: "/tmp/src/icon.tsx",
				content: `<path d="${PATH_DATA}" className="${CLASSES.join(" ")}" />`,
				values: blanked(...CLASSES),
			},
			// Each pair of the list is cut where a class list is cut: these are the
			// words the scan reads out of it, as the next row shows.
			"polygon points are blanked too": {
				path: "/tmp/src/icon.html",
				content: `<polygon points="0,0 100.5,50.25 3.7-2.1" class="gap-2" />`,
				values: { "gap-2": "read", "100.5": "absent", "50.25": "absent", "3.7-2.1": "absent" },
			},
			"attributes merely ending in points are read, numbers and all": {
				path: "/tmp/src/icon.html",
				content: `<polygon data-points="0,0 100.5,50.25 3.7-2.1" class="gap-2" />`,
				values: { "gap-2": "read", "100.5": "plain", "50.25": "plain", "3.7-2.1": "plain" },
			},
			"attributes merely ending in d are untouched": {
				path: "/tmp/src/icon.html",
				content: `<div id="p-4" data-d="m-2" class="gap-3"></div>`,
				values: { "p-4": "read", "gap-3": "read" },
			},
			// The fragment every blanked row holds absent is one the scan carves
			// out of path data nothing blanks.
			"path data in an attribute merely ending in d is read, fragments and all": {
				path: "/tmp/src/icon.tsx",
				content: `<path data-d="${PATH_DATA}" className="gap-2" />`,
				values: { "gap-2": "read", [FRAGMENT]: "plain" },
			},
			"d={expr} bindings still yield their classes": {
				path: "/tmp/src/icon.tsx",
				content: `const icon = <path d={cn("stroke-1")} />;`,
				values: { "stroke-1": "read" },
			},
			// The attribute names are ordinary variable names, and a variable can
			// hold a class list. Only an attribute of the element that draws the
			// geometry is blanked.
			"a script variable named d is not geometry, in JSX": {
				path: "/tmp/src/a.tsx",
				content: `export function A({ wide }) {\n  let d = "hidden md:block";\n  if (wide) d = "grid grid-cols-2";\n  return <div className={d} />;\n}`,
				values: { hidden: "read", "md:block": "read", grid: "read", "grid-cols-2": "read" },
			},
			"a script variable named d is not geometry, in minified script": {
				path: "/tmp/src/b.js",
				content: `function r(o){let d="flex items-center gap-2";return d}`,
				values: { flex: "read", "items-center": "read", "gap-2": "read" },
			},
			"a script variable named points is not geometry, in a Vue script": {
				path: "/tmp/src/c.vue",
				content: `<script setup>\nconst points = "text-lg font-bold";\n</script>\n<template><div :class="points">x</div></template>`,
				values: { "text-lg": "read", "font-bold": "read" },
			},
			"a script variable named d is not geometry, in a loop": {
				path: "/tmp/src/d.ts",
				content: `for (let i=0;i<n;i++) { d = "underline" }`,
				values: { underline: "read" },
			},
			// The body ends at the tag's own `>`: a `d="…"` belonging to the next
			// element, or an ordinary assignment after it, is not this tag's.
			"geometry after the tag closes is not blanked": {
				path: "/tmp/src/a.tsx",
				content: `<path d="${PATH_DATA}" /><div>let d = "hidden md:block";</div>`,
				values: blanked("hidden", "md:block"),
			},
			// Reading any start tag means reading tags whose attributes hold code. A
			// `{…}` container is that code: the `d` in it is a variable, and its
			// class list has to survive.
			"a d= assignment inside a JSX expression container is code, not geometry": {
				path: "/tmp/src/chart.tsx",
				content: `<Chart render={() => { const d = "hidden md:block"; return d; }} d="${PATH_DATA}" />`,
				values: blanked("hidden", "md:block"),
			},
			// `icon={<svg><path d="…"/></svg>}` — the container holds a tag of its
			// own, so the tags nest and the inner geometry is still blanked.
			"markup inside an expression container is still read as markup": {
				path: "/tmp/src/button.tsx",
				content: `<Button icon={<svg viewBox="0 0 24 24"><path d="${PATH_DATA}" className="gap-2" /></svg>} className="p-1" />`,
				values: blanked("gap-2", "p-1"),
			},
			// The values a region held are dropped when it turns out not to be a
			// start tag, and the walk carries on: the `<path>` below it is a start
			// tag, and its geometry is still blanked.
			"a discarded region still leaves the real geometry after it blanked": {
				path: "/tmp/src/a.tsx",
				content: `// <Portal escapes the stacking context\nconst d = "fixed inset-0";\nconst icon = <path d="${PATH_DATA}" className="gap-2" />;`,
				values: blanked("fixed", "inset-0", "gap-2"),
			},
		},
		(_case, row) => expectReading(row),
	);

	// Each start tag the geometry blanking has to read. A name list cannot say
	// which element draws geometry: `<circle d=…>` and `<use d=…>` are SVG, and
	// a wrapper component (`<SvgPath>`, `<IconPolygon>`, `<motion.path>`) can be
	// called anything. Each tag the list missed put its whole blob back in the
	// candidate set — 528 tokens against 9 for the same file written with
	// `<path>`. The body runs to the first `>` outside a quoted value or a JSX
	// expression container, so a `>` earlier in the tag does not end it.
	describe("blanks the geometry of each start tag", () => {
		rows<ReadingRow>(
			[
				"<circle d",
				"<ellipse points",
				"<use d",
				"<Glyph d",
				"<Icon.Shape points",
				"<svg:marker d",
				"<SvgPath d",
				"<IconPolygon points",
				"<MyPolyline points",
				"<path",
				"<Path",
				"<motion.path",
				"<svg:path",
				'<path aria-label="a > b" d',
				"<path onClick={() => go()} d",
				"<path title='x > y' d",
				"<path style={{ width: w > 2 ? 4 : 2 }} d",
			].map((opening): [string, ReadingRow] => {
				// A bare element name gets its attribute on a line of its own.
				const start = opening.includes(" ") ? opening : `${opening}\n  fill="none"\n  d`;
				return [
					`${opening}=…`,
					{
						path: "/tmp/src/icon.tsx",
						content: `${start}="${PATH_DATA}" className="gap-2" />`,
						values: blanked("gap-2"),
					},
				];
			}),
			(_case, row) => expectReading(row),
		);
	});

	// `a <b && c` is an operator, and reading it as a start tag would blank the
	// assignment that follows it inside the block.
	describe("a `<` that is a comparison opens no tag", () => {
		rows<ReadingRow>(
			[
				[`if (a <b && c) { const d = "underline"; }`, "underline"],
				[`const ok = n <max, d = "flex";`, "flex"],
				[`type T = Map<string, string>; let d = "sr-only";`, "sr-only"],
				[`const f = <T extends object>(o: T) => { const d = "truncate"; return d; };`, "truncate"],
			].map(([content, cls]): [string, ReadingRow] => [
				content,
				{ path: "/tmp/src/cmp.tsx", content, values: { [cls]: "read" } },
			]),
			(_case, row) => expectReading(row),
		);
	});

	// The `>` that ends a start tag is what proves there was one. A `<Word` in a
	// comment or a sentence opens a region nothing closes, and the next `d = "…"`
	// under it is an assignment: blanking it dropped a real class list with no
	// warning, whatever came after the quote.
	describe("a `<` in prose opens a region the markup grammar never closes", () => {
		rows<ReadingRow>(
			{
				"in a line comment": {
					path: "/tmp/src/a.ts",
					content: '// Wrap in <Portal to escape the stacking context\nconst d = "fixed inset-0";',
					values: { fixed: "read", "inset-0": "read" },
				},
				"in a doc comment": {
					path: "/tmp/src/a.ts",
					content: '/** see <Foo for details */\nconst points = "grid gap-2"',
					values: { grid: "read", "gap-2": "read" },
				},
				"in a comparison": {
					path: "/tmp/src/a.ts",
					content: 'const a = x <y;\nconst d = "flex items-center";',
					values: { flex: "read", "items-center": "read" },
				},
			},
			(_case, row) => expectReading(row),
		);
	});

	test("finding the tag stays linear on a file full of d= assignments", () => {
		// Looking back from every `d="` for an enclosing tag reads the file again
		// per match: a file of 90,000 such lines took over a minute that way. Timed
		// over the build's reading alone: `readFile`'s parity checks, run per
		// candidate, are no part of what is timed.
		expectLinear(
			"the geometry blanking of a file of d= assignments",
			(n) => `let d="x";\n`.repeat(n),
			(content) => buildClasses({ path: "/tmp/src/bundle.js", content }),
			22_500,
		);
	});

	test("a path wrapped over many lines keeps its lines, which the long-line guard counts", () => {
		// Blanked to one run of spaces, 40 lines of 306 characters became a line of
		// 12,336: RI-1411 told the author to split lines the file does not have, and
		// the scan lost the rest of the tag.
		const wrapped = Array.from({ length: 40 }, () => "M1,1".repeat(76)).join("\n");
		const { codes, classes } = readFile({
			path: "/tmp/src/icon.tsx",
			content: `<path d="${wrapped}" data-note="note-class hover:flex" />`,
		});
		expect(codes).toEqual([]);
		expect([...classes]).toEqual(expect.arrayContaining(["note-class", "hover:flex"]));
	});

	test("candidate spans still point at the original text", () => {
		candidatesOf({
			path: "/tmp/src/icon.tsx",
			content: `<path d="${PATH_DATA}" className="fill-accent hover:{p-1 m-1}" />`,
		});
	});
});
