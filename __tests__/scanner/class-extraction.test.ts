/**
 * How a file is read, by its type (scanner/class-extraction.ts): each pass the
 * file type has — its class attributes, its bindings and directives, its helper
 * calls — which read a class list wherever it is written, including on a line too
 * long for the whole-file scan, and then that scan, over what is left.
 */

import { describe, expect, test } from "vitest";
import { authoredCandidates } from "../../src/scanner/candidates.js";
import { MAX_LINE_LENGTH } from "../../src/scanner/token-grammar.js";
import {
	assignments,
	byValue,
	candidatesOf,
	classesOf,
	everyDialect,
	expectReading,
	PATH_DATA,
	pastLineLimit,
	type ReadingRow,
	read,
	readFile,
} from "../helpers/candidates.js";
import { withCode } from "../helpers/diagnostics.js";
import { rows } from "../helpers/rows.js";

describe("each file type's class lists", () => {
	// Each class the file writes is read, whatever origin it is read with.
	rows<ReadingRow>(
		{
			"reads a Vue :class object": {
				path: "/tmp/src/App.vue",
				content: `<template><div :class="{ hidden: collapsed, 'bg-red-500': danger }" /></template>`,
				values: { hidden: "read", "bg-red-500": "read" },
			},
			"reads a Svelte class: directive beside a class attribute": {
				path: "/tmp/src/routes/+page.svelte",
				content: `<div class:active={selected} class="flex"></div>`,
				values: { active: "read", flex: "read" },
			},
			"reads a Solid classList's keys": {
				path: "/tmp/src/routes/index.tsx",
				content: `<div classList={{ hidden: collapsed(), "bg-red-500": danger() }} />`,
				values: { hidden: "read", "bg-red-500": "read" },
			},
			"reads a Lit classMap's keys": {
				path: "/tmp/src/components/card.ts",
				content: `html\`<div class=\${classMap({ hidden: collapsed, "bg-red-500": danger })}></div>\`;`,
				values: { hidden: "read", "bg-red-500": "read" },
			},
		},
		(_case, row) => expectReading(row),
	);
});

/**
 * A markup attribute value has no escapes and may span lines, where a
 * JavaScript string ends on its line (scanner/regions.ts): a class list broken
 * over lines is one class list, in every dialect that writes markup.
 */
describe("a class attribute over several lines", () => {
	test.each([
		["/tmp/src/a.html", `<div class="p-2\n  rounded"></div>`],
		["/tmp/src/A.vue", `<template><div class="p-2\n  rounded"></div></template>`],
		["/tmp/src/A.svelte", `<div class="p-2\n  rounded"></div>`],
		["/tmp/src/A.astro", `<div class="p-2\n  rounded"></div>`],
		["/tmp/src/A.tsx", `const a = <div className="p-2\n  rounded" />;`],
		["/tmp/src/a.ts", 'const a = html`<div class="p-2\n  rounded"></div>`;'],
	])("is one class list in %s", (path, content) => {
		expectReading({ path, content, values: { "p-2": "attribute", rounded: "attribute" } });
	});
});

/**
 * `.astro` is HTML-shaped markup over a JavaScript frontmatter block, so it
 * needs both halves. On the generic token scan alone, static classes came
 * through by accident, while `class:list={…}` and any helper call in the
 * frontmatter did not.
 */
describe("an Astro file", () => {
	const PATH = "/app/src/Page.astro";

	// Each class the file writes is read, whatever origin it is read with.
	rows<ReadingRow>(
		{
			"reads a static class, class:list, and the frontmatter's helpers": {
				path: PATH,
				content: `---
import Card from "./Card.astro";
const extra = clsx("text-lg", cond && "font-bold");
---
<div class="flex gap-4" class:list={["shadow-md", extra, { underline: on }]}>
	<span class="tracking-widest">Hi</span>
</div>`,
				values: {
					flex: "read",
					"gap-4": "read",
					"shadow-md": "read",
					underline: "read",
					"text-lg": "read",
					"font-bold": "read",
					"tracking-widest": "read",
				},
			},
			"reads a recipe config in the frontmatter": {
				path: PATH,
				content: `---
const styles = cva("rounded", { variants: { size: { sm: "p-2", lg: "p-8" } } });
---
<div class={styles({ size: "sm" })}>x</div>`,
				values: { rounded: "read", "p-2": "read", "p-8": "read" },
			},
			// Only a fence at the very top opens one; a separator in the body is body.
			"does not mistake a --- inside markup for frontmatter": {
				path: PATH,
				content: `<div class="flex">---</div>\n<p class="p-4">after</p>`,
				values: { flex: "read", "p-4": "read" },
			},
			// The token scan skips a line longer than MAX_LINE_LENGTH, which is why
			// the attribute passes run unconditionally: on a long line they are the
			// only reader of the class list. Generated markup hits this routinely.
			"reads class:list on a line the whole-file scan drops": {
				path: PATH,
				content: `<div data-x="${pastLineLimit()}" class:list={["shadow-md"]} class="gap-4">y</div>`,
				values: { "shadow-md": "read", "gap-4": "read" },
			},
		},
		(_case, row) => expectReading(row),
	);

	test("reads frontmatter noise exactly as a .tsx file's imports are read", () => {
		// The scanner over-collects by design — a candidate that is not a utility
		// compiles to nothing — so the bar is parity with the JS extractor, not an
		// empty result. Anything Astro-specific beyond that would be a real leak.
		const source = `import Card from "./Card";\nexport const prerender = true;`;
		const tsx = classesOf({
			path: "/app/src/Page.tsx",
			content: `${source}\n<div className="flex">x</div>`,
		});
		const classes = classesOf({
			path: PATH,
			content: `---\n${source}\n---\n<div class="flex">x</div>`,
		});
		expect(classes).toContain("flex");
		// `---` is the fence itself; everything else must already appear for .tsx.
		expect(classes.filter((c) => c !== "---").sort()).toEqual(tsx.sort());
	});
});

// Inline SVG icons put the class attribute on the same line as kilobytes of
// path data. The token scan drops such a line, so every file type's attribute
// collector has to read the quoted value itself.
describe("a class list on a line the whole-file scan drops", () => {
	const LONG = pastLineLimit(PATH_DATA);

	// Each class the file writes is read, whatever origin it is read with.
	rows<ReadingRow>(
		{
			"is still read in a JSX className": {
				path: "/tmp/src/logo.tsx",
				content: `<path d="${LONG}" className="fill-[#222222] hover:stroke-2" />`,
				values: { "fill-[#222222]": "read", "hover:stroke-2": "read" },
			},
			"is still read in an HTML class": {
				path: "/tmp/src/icon.html",
				content: `<path d="${LONG}" class="m-2 p-4"/>`,
				values: { "m-2": "read", "p-4": "read" },
			},
			"is still read in a Vue static class": {
				path: "/tmp/src/Icon.vue",
				content: `<template><path d="${LONG}" class="gap-2"/></template>`,
				values: { "gap-2": "read" },
			},
			"is still read in a Svelte static class": {
				path: "/tmp/src/Icon.svelte",
				content: `<path d="${LONG}" class="stroke-2"/>`,
				values: { "stroke-2": "read" },
			},
			"is still read in an object literal's className": {
				path: "/tmp/src/cfg.ts",
				content: `const cfg = { pad: "${LONG}", className: "px-6" };`,
				values: { "px-6": "read" },
			},
			"is still read in an HTML -class attribute": {
				path: "/tmp/src/a.html",
				content: `<!-- ${LONG} --><div popper-class="p-2 flex"></div>`,
				values: { "p-2": "read", flex: "read" },
			},
			// A bare identifier value is not a class list; only its nested string
			// literals count. Both sit on a dropped line, so the token scan cannot
			// mask what the attribute collector reads.
			"is read as an expression where the value is one": {
				path: "/tmp/src/x.tsx",
				content: `<i data-pad="${LONG}" className={statusvar} /><b className={"flex"} />`,
				values: { statusvar: "absent", flex: "attribute" },
			},
		},
		(_case, row) => expectReading(row),
	);
});

describe("RI-1411, the lines the whole-file scan dropped", () => {
	const LONG = pastLineLimit(PATH_DATA);

	test("names the file whose lines were dropped", () => {
		const reading = readFile({
			path: "/tmp/src/logo.tsx",
			content: `<path d="${LONG}" className="p-2" />`,
		});
		expect(reading.codes).toEqual(["RI-1411"]);
		expect(withCode(reading, "RI-1411")).toEqual([expect.stringContaining("/tmp/src/logo.tsx")]);
	});

	test("counts a line wherever it ends: a carriage return, a line or paragraph separator", () => {
		// A file whose lines end in a carriage return is as many lines as it
		// shows: two long lines are two, and the short one between is read.
		for (const end of ["\r", "\u2028", "\u2029"]) {
			const content = `var a="${LONG}";${end}var b="bare-token";${end}var c="${LONG}";`;
			const { classes, warnings } = readFile({ path: "/tmp/src/a.js", content });
			expect(warnings, JSON.stringify(end)).toEqual([
				expect.stringContaining(": 2 line(s) longer"),
			]);
			expect(classes).toContain("bare-token");
		}
	});

	test("says nothing of a file with no long line, whatever its path", () => {
		expect(readFile({ path: "/tmp/src/ok.tsx", content: '<i className="p-1" />' }).codes).toEqual(
			[],
		);
		expect(
			readFile({ path: "/x/node_modules/lib/dist/index.js", content: 'var p="p-1";' }).codes,
		).toEqual([]);
	});

	test("has no path policy: a long line under node_modules is reported like any other", () => {
		// Which files are a dependency's is the scan's knowledge, not a substring
		// of the path — a linked workspace package lives outside `node_modules`
		// and is a dependency all the same (sources.test.ts).
		const reading = readFile({
			path: "/x/node_modules/lib/dist/index.js",
			content: `var p="${LONG}";`,
		});
		expect(reading.codes).toEqual(["RI-1411"]);
	});
});

describe("a class list longer than the line limit", () => {
	// The minified-input guard is the whole-file scan's: a class list is bounded
	// by its own delimiters, and a library's safelist() holding every icon class
	// in one string is the realistic case. Every collector used to drop it.
	const LONG = Array.from({ length: 2_000 }, (_, i) => `p-${i}`).join(" ");
	/** The list's last class and the one after it: read, the list is read whole. */
	const WHOLE = read("p-1999", "rounded");

	test("is longer than the line limit", () => {
		expect(LONG.length).toBeGreaterThan(MAX_LINE_LENGTH);
	});

	describe("is read whole", () => {
		rows<ReadingRow>(
			[
				...everyDialect(`${LONG} rounded`, WHOLE).map(([dialect, row]): [string, ReadingRow] => [
					`in a class list ${dialect}`,
					row,
				]),
				[
					"in a helper call",
					{ path: "x.tsx", content: `const a = cn("${LONG} rounded");`, values: WHOLE },
				],
				[
					"in a safelist() call",
					{ path: "x.js", content: `safelist("${LONG} rounded");`, values: WHOLE },
				],
			],
			(_case, row) => expectReading(row),
		);
	});
});

describe("a minified file", () => {
	test("loses its bare literals with the long line, and keeps its helper calls", () => {
		const content = `var pad="${pastLineLimit()}";var raw="m-2 bare-token";var a=cn("p-4 flex");var b=safelist("stroke-cap-round");`;
		expect(content.includes("\n")).toBe(false);
		// Helper calls are read from the raw content, outside the line-length
		// guard, so a library's minified dist keeps working. A bare string
		// literal on the dropped line is not read.
		expectReading({
			path: "/tmp/dist/lib.min.js",
			content,
			values: { "p-4": "read", flex: "read", "stroke-cap-round": "read", "m-2": "absent" },
		});
	});
});

describe("a template literal that never closes", () => {
	// A backtick inside a quoted binding is a real template: the quotes hold an
	// expression.
	rows<ReadingRow>(
		{
			// The template collector drops the unterminated tail, and the token scan
			// cannot see `p-4` either: `}` is not a token boundary.
			"loses the chunk after its last interpolation": {
				path: "/tmp/src/Tail.vue",
				content: `<div :class="\`a\${y}p-4" />`,
				values: { "p-4": "absent" },
			},
			"is the only one that does: a closed template reads the chunk after an interpolation": {
				path: "/tmp/src/Tail.vue",
				content: `<div :class="\`a\${y}p-4\`" />`,
				values: { "p-4": "read" },
			},
		},
		(_case, row) => expectReading(row),
	);
});

// A template value is read as a literal, which is what makes `base: \`px-2\``
// mean what `base: "px-2"` means. The cost is prose: documentation writes
// `` `class:` `` and `` `className:` `` in code spans, and a sentence read as a
// literal becomes an attribute-origin class list — one the editor offers to
// rename. The guard is the file's regions (scanner/regions.ts): a site in a
// comment or prose is no site, and a value starts only where one can.
describe("a template value", () => {
	test("is a class list, whose classes carry the helper's origin", () => {
		// Origin drives the editor: a class the config writes is a class
		// reference, with a hover, a swatch and a rename. Read as code, these
		// reached it as whole-file-scan tokens instead.
		const candidates = candidatesOf({
			path: "/tmp/src/b.tsx",
			content: "const b = tv({ base: `hover:underline px-2` });",
		});
		expect(assignments(candidates, ["hover:underline", "px-2"])).toEqual([
			"hover:underline: helper tv #0",
			"px-2: helper tv #0",
		]);
	});

	test("is read on a line that also holds a closed template", () => {
		// The template earlier on the line is closed code, so the value's own
		// backtick opens a template of its own.
		expectReading({
			path: "/tmp/src/a.tsx",
			content: "const x = `p-1`; const b = tv({ base: `px-2` });",
			values: { "p-1": "plain", "px-2": "helper" },
		});
	});
});

describe("documentation prose", () => {
	const PROSE = "| `.svelte` | `class:` directive names, `class=` expressions. |";

	test("a code span in Markdown contributes no attribute-origin candidate", () => {
		// The backtick after `class:` closes the span — it opens no value. Read as
		// a template literal it ran to the next backtick, and the prose between
		// them became a class list.
		const candidates = candidatesOf({ path: "/tmp/docs/scanning.md", content: PROSE });
		expect(candidates.filter((c) => c.origin === "attribute")).toEqual([]);
		// The words are still read, as all prose is: by the whole-file scan, so
		// they are "plain", which `authoredCandidates` excludes.
		expect(byValue(candidates, "directive").origin).toBe("plain");
		expect(authoredCandidates({ path: "/tmp/docs/scanning.md", content: PROSE })).toEqual([]);
	});

	test("a value in a comment on an over-long line keeps its classes", () => {
		// On a line the token scan drops, this pass is the only reader: skipping the
		// value outright lost the classes, with RI-1411 the only trace and its text
		// promising the opposite. A site in a comment is no site, so they come back
		// as a literal no editor diagnostic acts on.
		expectReading({
			path: "/tmp/src/long.tsx",
			content: `const b = "${pastLineLimit()}"; // was <div className={\`flex-long p-9\`} />`,
			values: { "flex-long": "expression", "p-9": "expression" },
		});
	});

	test.each([
		// A JSDoc paragraph and a `//` aside, where the span opens right after the
		// key instead of closing there.
		"/**\n * Every root rejects a negative class: `-flex`, `-grid`.\n */",
		"\t// cannot tell a variant name from a class: `size`, `solid` and",
	])("a comment's code span is prose too: %s", (content) => {
		const candidates = candidatesOf({ path: "/tmp/src/a.ts", content });
		expect(candidates.filter((c) => c.origin === "attribute")).toEqual([]);
	});

	test("a quoted value in a code span is still read", () => {
		// Only a backtick is guarded. `className="px-2"` in a documentation table
		// is a class list wherever it is written, and the sentence around it prose.
		expectReading({
			path: "/tmp/docs/scanning.md",
			content: 'Write `className="px-2 flex"` on the element.',
			values: { "px-2": "attribute", flex: "attribute", on: "plain", the: "plain" },
		});
	});
});

// `popper-class="p-2 flex"` is how component libraries pass a class list to an
// inner element, and `.html` has always read it. Narrowing the HTML matcher to
// exclude `-class` cost those classes their attribute origin — so no hover,
// rename, swatch or diagnostic in the editor — and lost them outright on a line
// the token scan drops (above).
describe("an HTML -class attribute", () => {
	test.each(["popper-class", "data-class", "content-class"])(
		"%s holds a class list, with the attribute origin",
		(attribute) => {
			expectReading({
				path: "/tmp/src/a.html",
				content: `<div ${attribute}="p-2 flex"></div>`,
				values: { "p-2": "attribute", flex: "attribute" },
			});
		},
	);

	test("is not an attribute merely ending in the letters of class", () => {
		expectReading({
			path: "/tmp/src/a.html",
			content: `<div notclass="p-2"></div>`,
			values: { "p-2": "plain" },
		});
	});
});
