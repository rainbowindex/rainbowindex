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
import type { SourceExtractionInput } from "../../src/scanner/class-extraction.js";
import {
	BINDINGS,
	everyDialect,
	type ReadingRow,
	read,
	readFile,
	readings,
} from "../helpers/engine/candidates.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { rows } from "../helpers/kit/rows.js";

/** The RI-1412 lines reading `input` reports, the build's and the editor's alike. */
const warn = (input: SourceExtractionInput): string[] => withCode(readFile(input).found, "RI-1412");

/** A file, named for where it holds what it holds. */
type Files = ReadonlyArray<readonly [name: string, input: SourceExtractionInput]>;

/** The escaped form of two values with spaces, which a class list holds as written. */
const ESCAPED = ["bg-[url('a_b')]", "grid-cols-[1fr_2fr]"];

/** A file holding whitespace in an arbitrary value where a class list is read: one RI-1412 each. */
const REPORTS: Files = [
	...["bg-[url('a b')]", "grid-cols-[1fr 2fr]", "content-[a b]", "shadow-[0 2px red]"].flatMap(
		(cls) => everyDialect(cls, {}, `a class list holding ${cls}`),
	),
	[
		"an HTML class attribute left open",
		{ path: "/tmp/src/a.html", content: `<div class="grid-cols-[1fr 2fr]">` },
	],
	[
		"a self-closed Vue class attribute",
		{ path: "/tmp/a.vue", content: `<template><i class="content-[a b]"/></template>` },
	],
	[
		"a self-closed Svelte class attribute",
		{ path: "/tmp/a.svelte", content: `<i class="content-[a b]"/>` },
	],
	[
		"a class helper's argument",
		{ path: "/tmp/src/a.tsx", content: `const c = cn("shadow-[0 2px red]");` },
	],
	[
		"a safelist() argument",
		{ path: "/tmp/src/a.tsx", content: `safelist("content-['hello world']");` },
	],
	// collectAssignedValues (attribute) and collectCallArguments (helper) both
	// tokenize this value — the reader must still get one line.
	[
		"a value an attribute and a nested helper both read",
		{ path: "/tmp/src/a.tsx", content: `<div className={cn("bg-[url('a b')]")} />` },
	],
	[
		"a literal inside a :class binding",
		{
			path: "/tmp/a.vue",
			content: `<template><div :class="[on ? 'bg-[url(a b)]' : '']"/></template>`,
		},
	],
];

/** A file whose bracketed whitespace is code or prose, not a class: no RI-1412. */
const QUIET: Files = [
	// The exact false positive the filter order guards: this is JS, and it sits
	// inside a class-list context.
	[
		"a JS property access in a className expression",
		{ path: "/tmp/src/a.tsx", content: `<div className={styles["my class"]} />` },
	],
	[
		"a JS property access in a helper call",
		{ path: "/tmp/src/a.tsx", content: `<div className={cn(styles["my class"], "p-4")} />` },
	],
	[
		"a string the whole-file scan alone reads",
		{ path: "/tmp/src/a.tsx", content: `const label = "select [a b] first";` },
	],
	[
		"prose the whole-file scan alone reads",
		{ path: "/tmp/readme.md", content: "See the [a b] note." },
	],
	["an equality operand", { path: "/tmp/src/a.tsx", content: `const on = mode === "[a b]";` }],
	// Vue's array syntax and Alpine's binding read as one bracketed token with
	// spaces in it. The value is an expression; its string literals are the
	// class lists, and those are read (below).
	...BINDINGS.map(
		({ path, content }) => [`a class binding: ${content}`, { path, content }] as const,
	),
	...everyDialect(ESCAPED.join(" "), {}, "the escaped form"),
	...everyDialect("p-4 hover:bg-red-500 -mt-2 w-1/2", {}, "a real component's classes"),
];

describe("RI-1412", () => {
	describe("is reported once", () => {
		rows(REPORTS, (_case, input) => {
			expect(warn(input)).toHaveLength(1);
		});
	});

	describe("is not reported", () => {
		rows(QUIET, (_case, input) => {
			expect(warn(input)).toEqual([]);
		});
	});

	test("names the class, and the spelling that keeps the space", () => {
		const [warning] = warn({
			path: "/tmp/src/a.tsx",
			content: `<div className="bg-[url('a b')]" />`,
		});
		expect(warning).toContain(`"bg-[url('a b')]"`);
		expect(warning).toContain('Use "_" for a space');
	});
});

describe("what a quiet file still collects", () => {
	readings([
		...BINDINGS.map(({ path, content, classes }): [string, ReadingRow] => [
			`a class binding's literals: ${content}`,
			{ path, content, values: read(...classes) },
		]),
		...everyDialect(ESCAPED.join(" "), read(...ESCAPED), "the escaped form"),
	]);
});
