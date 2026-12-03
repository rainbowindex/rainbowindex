import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { candidatesOf, classesOf, PATH_DATA, readFile } from "../helpers/candidates.js";
import { expectLinear } from "../helpers/linear.js";

// ---------------------------------------------------------------------------
// SVG geometry attributes are not class lists
// ---------------------------------------------------------------------------
// The token grammar reads SVG path data as hundreds of digit fragments, so the
// scan blanks a start tag's geometry (scanner/svg-geometry.ts) before reading.
// Raising the line-length guard from 2,000 to 10,000 let a 4,675-character inline
// `d="…"` line reach the whole-file scan, where SVG path data tokenizes into
// hundreds of digit fragments — 33 candidates became 845. They match no
// utility and carry the "plain" origin editors skip, so nothing rendered
// wrong; each one just cost a compile lookup and a cache entry on every build
// of every file with an inline icon.

const LOGO_TSX = readFileSync(join(import.meta.dirname, "fixtures/logo.tsx.txt"), "utf8");

/** The fragment the token grammar carves out of {@link PATH_DATA} when it is not blanked. */
const FRAGMENT = PATH_DATA.slice(PATH_DATA.indexOf(",") + 1);

/** The build's classes for the file at `path`, read through `readFile`: both readings, held to one another. */
const classesIn = (path: string, content: string): string[] => [
	...readFile({ path, content }).classes,
];

describe("inline SVG path data", () => {
	const input = { path: "/tmp/src/components/icons/logo.tsx", content: LOGO_TSX };

	test("does not inflate the candidate count", () => {
		const candidates = candidatesOf(input);
		// The file's literals and attributes, none of its identifiers. The upper
		// bound is what matters: 845 is the failure being guarded against.
		expect(candidates.length).toBeGreaterThan(15);
		expect(candidates.length).toBeLessThan(45);
	});

	test("emits no path-data fragments", () => {
		const values = candidatesOf(input).map((candidate) => candidate.value);
		expect(values).not.toContain("9.17-57.2");
		expect(values).not.toContain("40c-.35-1.1-1.04-2.03-1.98-2.67-.86-.59-1.87-.9-2.92-.9-.66");
		expect(values).not.toContain("2.56c-1.76.19-3.28");
		// No candidate may be a bare number sequence carved out of path data.
		// The viewBox numbers are the deliberate exception: they predate the
		// regression and cost three entries, not eight hundred.
		const numeric = values.filter((value) => /^[\d.]+[-,]/.test(value));
		expect(numeric).toEqual([]);
	});

	test("keeps every real class in the file", () => {
		const classes = classesIn(input.path, input.content);
		for (const cls of ["fill-[#222]", "fill-[#fff]", "fill-foreground", "fill-accent"]) {
			expect(classes).toContain(cls);
		}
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

	test("real classes survive alongside a masked d attribute", () => {
		const content = `<path d="${PATH_DATA}" className="${CLASSES.join(" ")}" />`;
		const classes = classesIn("/tmp/src/icon.tsx", content);
		for (const cls of CLASSES) expect(classes).toContain(cls);
	});

	test("polygon points are blanked too", () => {
		const content = `<polygon points="0,0 100.5,50.25 3.7-2.1" class="gap-2" />`;
		const classes = classesIn("/tmp/src/icon.html", content);
		expect(classes).toContain("gap-2");
		expect(classes).not.toContain("100.5,50.25");
		expect(classes).not.toContain("3.7-2.1");
	});

	test("attributes merely ending in d are untouched", () => {
		const content = `<div id="p-4" data-d="m-2" class="gap-3"></div>`;
		const classes = classesIn("/tmp/src/icon.html", content);
		expect(classes).toContain("p-4");
		expect(classes).toContain("gap-3");
	});

	test("d={expr} bindings still yield their classes", () => {
		const content = `const icon = <path d={cn("stroke-1")} />;`;
		const classes = classesIn("/tmp/src/icon.tsx", content);
		expect(classes).toContain("stroke-1");
	});

	test("a script variable named d or points is not geometry", () => {
		// The attribute names are ordinary variable names, and a variable can hold
		// a class list. Only an attribute of the element that draws the geometry
		// is blanked.
		const cases = [
			[
				"/tmp/src/a.tsx",
				`export function A({ wide }) {\n  let d = "hidden md:block";\n  if (wide) d = "grid grid-cols-2";\n  return <div className={d} />;\n}`,
				["hidden", "md:block", "grid", "grid-cols-2"],
			],
			[
				"/tmp/src/b.js",
				`function r(o){let d="flex items-center gap-2";return d}`,
				["flex", "items-center", "gap-2"],
			],
			[
				"/tmp/src/c.vue",
				`<script setup>\nconst points = "text-lg font-bold";\n</script>\n<template><div :class="points">x</div></template>`,
				["text-lg", "font-bold"],
			],
			["/tmp/src/d.ts", `for (let i=0;i<n;i++) { d = "underline" }`, ["underline"]],
		] as const;
		for (const [path, content, expected] of cases) {
			const classes = classesIn(path, content);
			expect(classes, path).toEqual(expect.arrayContaining([...expected]));
		}
	});

	// Each start tag the geometry blanking has to read. A name list cannot say
	// which element draws geometry: `<circle d=…>` and `<use d=…>` are SVG, and
	// a wrapper component (`<SvgPath>`, `<IconPolygon>`, `<motion.path>`) can be
	// called anything. Each tag the list missed put its whole blob back in the
	// candidate set — 528 tokens against 9 for the same file written with
	// `<path>`. The body runs to the first `>` outside a quoted value or a JSX
	// expression container, so a `>` earlier in the tag does not end it.
	test.each([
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
	])("blanks the geometry of %s=…", (opening) => {
		// A bare element name gets its attribute on a line of its own.
		const start = opening.includes(" ") ? opening : `${opening}\n  fill="none"\n  d`;
		const content = `${start}="${PATH_DATA}" className="gap-2" />`;
		const values = candidatesOf({ path: "/tmp/src/icon.tsx", content }).map((c) => c.value);
		expect(values).toContain("gap-2");
		expect(values).not.toContain(FRAGMENT);
	});

	test("geometry after the tag closes is not blanked", () => {
		// The body ends at the tag's own `>`: a `d="…"` belonging to the next
		// element, or an ordinary assignment after it, is not this tag's.
		const content = `<path d="${PATH_DATA}" /><div>let d = "hidden md:block";</div>`;
		const classes = classesIn("/tmp/src/a.tsx", content);
		expect(classes).toContain("hidden");
		expect(classes).toContain("md:block");
	});

	test("a d= assignment inside a JSX expression container is code, not geometry", () => {
		// Reading any start tag means reading tags whose attributes hold code. A
		// `{…}` container is that code: the `d` in it is a variable, and its class
		// list has to survive.
		const content = `<Chart render={() => { const d = "hidden md:block"; return d; }} d="${PATH_DATA}" />`;
		const classes = classesIn("/tmp/src/chart.tsx", content);
		expect(classes).toContain("hidden");
		expect(classes).toContain("md:block");
		expect(classes).not.toContain(FRAGMENT);
	});

	test("markup inside an expression container is still read as markup", () => {
		// `icon={<svg><path d="…"/></svg>}` — the container holds a tag of its own,
		// so the tags nest and the inner geometry is still blanked.
		const content = `<Button icon={<svg viewBox="0 0 24 24"><path d="${PATH_DATA}" className="gap-2" /></svg>} className="p-1" />`;
		const classes = classesIn("/tmp/src/button.tsx", content);
		expect(classes).toContain("gap-2");
		expect(classes).toContain("p-1");
		expect(classes).not.toContain(FRAGMENT);
	});

	// `a <b && c` is an operator, and reading it as a start tag would blank the
	// assignment that follows it inside the block.
	test.each([
		[`if (a <b && c) { const d = "underline"; }`, "underline"],
		[`const ok = n <max, d = "flex";`, "flex"],
		[`type T = Map<string, string>; let d = "sr-only";`, "sr-only"],
		[`const f = <T extends object>(o: T) => { const d = "truncate"; return d; };`, "truncate"],
	])("a `<` that is a comparison opens no tag: %s", (content, cls) => {
		expect(classesIn("/tmp/src/cmp.tsx", content)).toContain(cls);
	});

	// The `>` that ends a start tag is what proves there was one. A `<Word` in a
	// comment or a sentence opens a region nothing closes, and the next `d = "…"`
	// under it is an assignment: blanking it dropped a real class list with no
	// warning, whatever came after the quote.
	test.each([
		[
			'// Wrap in <Portal to escape the stacking context\nconst d = "fixed inset-0";',
			["fixed", "inset-0"],
		],
		['/** see <Foo for details */\nconst points = "grid gap-2"', ["grid", "gap-2"]],
		['const a = x <y;\nconst d = "flex items-center";', ["flex", "items-center"]],
	])("a `<` in prose opens a region the markup grammar never closes: %s", (content, classes) => {
		expect(classesIn("/tmp/src/a.ts", content)).toEqual(expect.arrayContaining(classes));
	});

	test("a discarded region still leaves the real geometry after it blanked", () => {
		// The values a region held are dropped when it turns out not to be a start
		// tag, and the walk carries on: the `<path>` below it is a start tag, and
		// its geometry is still blanked.
		const content = `// <Portal escapes the stacking context\nconst d = "fixed inset-0";\nconst icon = <path d="${PATH_DATA}" className="gap-2" />;`;
		const classes = classesIn("/tmp/src/a.tsx", content);
		expect(classes).toContain("fixed");
		expect(classes).toContain("inset-0");
		expect(classes).toContain("gap-2");
		expect(classes).not.toContain(FRAGMENT);
	});

	test("finding the tag stays linear on a file full of d= assignments", () => {
		// Looking back from every `d="` for an enclosing tag reads the file again
		// per match: a file of 90,000 such lines took over a minute that way.
		expectLinear(
			"the geometry blanking of a file of d= assignments",
			(n) => `let d="x";\n`.repeat(n),
			(content) => classesOf("/tmp/src/bundle.js", content),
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
