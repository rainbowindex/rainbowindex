/**
 * RI-1412: whitespace inside an arbitrary value.
 *
 * A class name cannot contain whitespace: `class`, `@a`/`@apply` and
 * `safelist()` all split on it, so `bg-[url('a b')]` reaches the browser as
 * two tokens and matches nothing. The scanner has always dropped these; the
 * warning exists so the author is told, instead of hunting for missing CSS.
 *
 * The gate is provenance, not shape. Only a collector that treats its input as
 * a class list may report — the whole-file scan's grammar also matches JS and
 * prose, where bracketed whitespace is ordinary. So the suite is two tables:
 * where a class list holds the whitespace, which reports once, and where code
 * or prose does, which stays quiet.
 */

import { describe, expect, test } from "vitest";
import { BINDINGS, classesOf, EACH_DIALECT, readFile } from "../helpers/candidates.js";
import { withCode } from "../helpers/diagnostics.js";

/** The RI-1412 lines reading `content` at `path` reports, the build's and the editor's alike. */
const warn = (content: string, path = "/tmp/src/a.tsx"): string[] =>
	withCode(readFile({ path, content }).found, "RI-1412");

/** A file holding whitespace in an arbitrary value where a class list is read: one RI-1412 each. */
const REPORTS: ReadonlyArray<readonly [string, string, string]> = [
	...EACH_DIALECT.flatMap(([name, { path, classList }]) =>
		["bg-[url('a b')]", "grid-cols-[1fr 2fr]", "content-[a b]", "shadow-[0 2px red]"].map(
			(cls) => [`a class list in .${name}: ${cls}`, path, classList(cls)] as const,
		),
	),
	["an HTML class attribute left open", "/tmp/src/a.html", `<div class="grid-cols-[1fr 2fr]">`],
	[
		"a self-closed Vue class attribute",
		"/tmp/a.vue",
		`<template><i class="content-[a b]"/></template>`,
	],
	["a self-closed Svelte class attribute", "/tmp/a.svelte", `<i class="content-[a b]"/>`],
	["a class helper's argument", "/tmp/src/a.tsx", `const c = cn("shadow-[0 2px red]");`],
	["a safelist() argument", "/tmp/src/a.tsx", `safelist("content-['hello world']");`],
	// collectAssignedValues (attribute) and collectCallArguments (helper) both
	// tokenize this value — the reader must still get one line.
	[
		"a value an attribute and a nested helper both read",
		"/tmp/src/a.tsx",
		`<div className={cn("bg-[url('a b')]")} />`,
	],
	[
		"a literal inside a :class binding",
		"/tmp/a.vue",
		`<template><div :class="[on ? 'bg-[url(a b)]' : '']"/></template>`,
	],
];

/** A file whose bracketed whitespace is code or prose, not a class: no RI-1412. */
const QUIET: ReadonlyArray<readonly [string, string, string]> = [
	// The exact false positive the filter order guards: this is JS, and it sits
	// inside a class-list context.
	[
		"a JS property access in a className expression",
		"/tmp/src/a.tsx",
		`<div className={styles["my class"]} />`,
	],
	[
		"a JS property access in a helper call",
		"/tmp/src/a.tsx",
		`<div className={cn(styles["my class"], "p-4")} />`,
	],
	[
		"a string the whole-file scan alone reads",
		"/tmp/src/a.tsx",
		`const label = "select [a b] first";`,
	],
	["prose the whole-file scan alone reads", "/tmp/readme.md", "See the [a b] note."],
	["an equality operand", "/tmp/src/a.tsx", `const on = mode === "[a b]";`],
	// Vue's array syntax and Alpine's binding read as one bracketed token with
	// spaces in it. The value is an expression; its string literals are the
	// class lists, and those are read (below).
	...BINDINGS.map(({ path, content }) => [`a class binding: ${content}`, path, content] as const),
	...EACH_DIALECT.flatMap(([name, { path, classList }]) => [
		[
			`the escaped form in .${name}`,
			path,
			classList("bg-[url('a_b')] grid-cols-[1fr_2fr]"),
		] as const,
		[
			`a real component's classes in .${name}`,
			path,
			classList("p-4 hover:bg-red-500 -mt-2 w-1/2"),
		] as const,
	]),
];

describe("RI-1412", () => {
	test.each(REPORTS)("is reported once for %s", (_case, path, content) => {
		expect(warn(content, path)).toHaveLength(1);
	});

	test.each(QUIET)("is not reported for %s", (_case, path, content) => {
		expect(warn(content, path)).toEqual([]);
	});

	test("names the class, and the spelling that keeps the space", () => {
		const [warning] = warn(`<div className="bg-[url('a b')]" />`);
		expect(warning).toContain(`"bg-[url('a b')]"`);
		expect(warning).toContain('Use "_" for a space');
	});
});

describe("what a quiet file still collects", () => {
	test.each(BINDINGS)("a class binding's literals: $content", ({ path, content, classes }) => {
		expect(classesOf(path, content)).toEqual(expect.arrayContaining([...classes]));
	});

	test.each(EACH_DIALECT)("the escaped form, in .%s", (_name, { path, classList }) => {
		expect(classesOf(path, classList("bg-[url('a_b')] grid-cols-[1fr_2fr]"))).toEqual(
			expect.arrayContaining(["bg-[url('a_b')]", "grid-cols-[1fr_2fr]"]),
		);
	});
});
