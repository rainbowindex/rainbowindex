/**
 * What the scanner finds, dialect by dialect and region by region.
 *
 * Every file type is read as a dialect — script, JSX, markup, Markdown — and
 * each region of it as code, a tag, a literal, a comment or text, once, by
 * scanner/regions.ts (whose own suite is regions.test.ts). Before that model
 * five readers each decided for themselves where a quote opens a literal and
 * where a class-list site counts, and the suites chose a file type case by
 * case. This table asks the same questions of every dialect, so a reader that
 * moves one region's answer is seen in all of them.
 *
 * A row says what a correct scanner does, and the scanner does it in every
 * row: a row it stops holding fails.
 */

import { describe, expect, test } from "vitest";
import {
	DIALECTS,
	type Reading,
	type ReadingRow,
	readFile,
	readings,
} from "../helpers/engine/candidates.js";
import { rows } from "../helpers/kit/rows.js";

/** A variant config whose key is a class name elsewhere: the prune drops a key nothing else quotes. */
const CVA = 'const b = cva("p-2", { variants: { rounded: { true: "border" } } });';

/** A region of one dialect's file, and what reading the file gives the values it names. */
interface Row {
	readonly dialect: keyof typeof DIALECTS;
	readonly region: string;
	readonly content: string;
	readonly values: Readonly<Record<string, Reading>>;
}

/** What a row whose region holds `rounded` reads: the class, with any origin. */
const ROUNDED = { rounded: "read" } as const;

const MARKUP = ["vue", "svelte", "astro", "html"] as const;
/** A markup dialect's file holding `markup` where its markup goes: a Vue file's in its template. */
const wrapped = (dialect: (typeof MARKUP)[number], markup: string) =>
	dialect === "vue" ? `<template>${markup}</template>` : markup;

const ROWS: readonly Row[] = [
	// A class where each dialect writes one.
	...(["tsx", "jsx", "mdx"] as const).map((dialect) => ({
		dialect,
		region: "a class attribute",
		content: `${CVA}\nexport const V = () => <div className="rounded" />;\n`,
		values: ROUNDED,
	})),
	...(["ts", "js"] as const).map((dialect) => ({
		dialect,
		region: "a string literal",
		content: `${CVA}\nconst k = "rounded";\n`,
		values: ROUNDED,
	})),
	...([...MARKUP, "md"] as const).map((dialect) => ({
		dialect,
		region: "a class attribute",
		content: DIALECTS[dialect].classList("rounded"),
		values: ROUNDED,
	})),

	// An apostrophe in text is no quote: what follows is read as before.
	...(["tsx", "jsx"] as const).map((dialect) => ({
		dialect,
		region: "a class after an apostrophe in JSX text",
		content: `${CVA}\nexport const V = () => (<><p>Don't</p><div className="rounded" /></>);\n`,
		values: ROUNDED,
	})),
	{
		dialect: "mdx",
		region: "a class after an apostrophe in prose",
		content: `${CVA}\n\nDon't.\n\n<div className="rounded" />\n`,
		values: ROUNDED,
	},
	{
		dialect: "md",
		region: "a class after an apostrophe in prose",
		content: `\`\`\`js\n${CVA}\n\`\`\`\n\nDon't.\n\n<div class="rounded"></div>\n`,
		values: ROUNDED,
	},
	...MARKUP.map((dialect) => ({
		dialect,
		region: "a class after an apostrophe in text",
		content: wrapped(dialect, `<p>Don't</p><div class="rounded"></div>\n`),
		values: ROUNDED,
	})),

	// A regex literal's quote is no quote either.
	...(["ts", "js"] as const).map((dialect) => ({
		dialect,
		region: "a string after a regex literal holding a quote",
		content: `${CVA}\nconst r = /'/;\nconst k = "rounded";\n`,
		values: ROUNDED,
	})),

	// The frontmatter is its own script; its config does not delete the markup's class.
	{
		dialect: "astro",
		region: "a class beside a frontmatter variant config",
		content: `---\n${CVA}\n---\n<div class="rounded"></div>\n`,
		values: ROUNDED,
	},

	// A site quoted in a comment is not a site: its literal's words are read as
	// a literal of code is, and no author wrote them as classes.
	{
		dialect: "tsx",
		region: "a helper call in a line comment",
		content: '// prefer cn("p-2 flex") here\nexport const x = 1;\n',
		values: { "p-2": "expression", flex: "expression" },
	},
	{
		dialect: "tsx",
		region: "a class attribute in a block comment",
		content: '/* old: <div className="p-2 flex"> */\nexport const x = 1;\n',
		values: { "p-2": "expression", flex: "expression" },
	},
];

/**
 * The dialect each extension reads in, by a file only that dialect reads as
 * written: JSX elements in `.js`, `.jsx` and `.tsx`, and a type assertion's `<` in
 * `.ts`. A word after a tag's `>` is text, which the JSX reading blanks nothing of,
 * and a `<` in `.ts` leaves that word code.
 */
describe("a file's dialect, by its extension", () => {
	const content = 'const a = <p hidden="x"> flex </p>;\n';
	describe("whether it reads JSX", () => {
		rows(
			[
				["a.ts", false],
				["a.js", true],
				["a.jsx", true],
				["a.tsx", true],
			],
			(path, jsx) => {
				expect(readFile({ path, content }).classes.has("flex")).toBe(jsx);
			},
		);
	});

	describe("has none, and is read whole", () => {
		rows(
			["a.mjs", "a.cjs", "a.php", "a.css"].map((path) => [path, path] as const),
			(_name, path) => {
				const { classes } = readFile({ path, content: "const resize = flex;" });
				expect([...classes]).toEqual(expect.arrayContaining(["resize", "flex"]));
			},
		);
	});
});

describe("the scanner, dialect by dialect", () => {
	describe("reads each region as its dialect does", () => {
		readings(
			ROWS.map(({ dialect, region, content, values }): [string, ReadingRow] => [
				`${dialect}: ${region}`,
				{ path: DIALECTS[dialect].path, content, values },
			]),
		);
	});

	test("asks every dialect it scans", () => {
		// The kit's list (helpers/engine/candidates.ts) is every dialect the other suites ask.
		expect([...new Set(ROWS.map(({ dialect }) => dialect))].sort()).toEqual(
			Object.keys(DIALECTS).sort(),
		);
	});
});
