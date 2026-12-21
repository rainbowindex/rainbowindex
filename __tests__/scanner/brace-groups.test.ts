/**
 * A brace group where a class list is read. A class list has no groups: the
 * browser reads it word by word and nothing rewrites it, so the token scan
 * reports a brace group there (RI-1413), with the classes to write, and reads
 * past it (scanner/token-scan.ts). A file's text is read for whatever it holds,
 * so a group there goes unsaid. The fix the message offers is written by the
 * group expander (vocabulary/groups.ts).
 *
 * This suite is where the scanner's reading of a brace group is pinned; the
 * place a diagnostic points at, and how often it is said, is
 * file-diagnostics.test.ts's.
 */

import { describe, expect, test } from "vitest";
import { authoredCandidates } from "../../src/scanner/candidates.js";
import { MAX_VARIANT_GROUP_DEPTH } from "../../src/vocabulary/groups.js";
import { buildClasses, readFile } from "../helpers/engine/candidates.js";
import { expectLinear } from "../helpers/kit/linear.js";
import { rows } from "../helpers/kit/rows.js";
import { spanText } from "../helpers/kit/spans.js";

/** `depth` groups, each the only member of the one around it, around `x`. */
const nest = (depth: number): string => `${"a:{".repeat(depth)}x${"}".repeat(depth)}`;

describe("a brace group where a class list is read", () => {
	/**
	 * What reading `content` at `path` yields: every class the build reads, the
	 * ones it reads as an author's (`authoredCandidates`), and what it reported.
	 */
	function read(path: string, content: string) {
		// Both readings, held to one another (`readFile`); the editor's alone says
		// where, and the span is the text the message quotes.
		const { classes, found, codes, warnings } = readFile({ path, content });
		for (const diagnostic of found) {
			if (diagnostic.code !== "RI-1413") continue;
			expect(diagnostic.message).toContain(spanText(content, diagnostic).slice(0, 200));
		}
		const authored = authoredCandidates({ path, content }).map(({ value }) => value);
		return { classes: [...classes], authored, codes, warnings };
	}

	describe("reports it with the classes to write, and reads none of it", () => {
		rows(
			{
				"one level": ["hover:{underline p-4}", "hover:underline hover:p-4"],
				chained: ["sm:hover:{flex}", "sm:hover:flex"],
				nested: ["sm:{hover:{a b} c}", "sm:hover:a sm:hover:b sm:c"],
				marked: ["hover:{p-4 p-2}!", "hover:p-4! hover:p-2!"],
			},
			(_name, [group, fix]) => {
				// The classes on either side keep their own spans (`readFile`).
				const { authored, codes, warnings } = read(
					"a.html",
					`<div class="m-1 ${group} flex"></div>`,
				);
				expect(authored).toEqual(["m-1", "flex"]);
				expect(codes).toEqual(["RI-1413"]);
				expect(warnings[0]).toContain(`\`${group}\``);
				expect(warnings[0]).toContain(`Write \`${fix}\`.`);
				expect(warnings[0]).toMatch(/^\[RI-1413\] a\.html:/);
			},
		);
	});

	// `hover:{p-4 bg-brand-100 underline}` puts `bg-brand-100` in the DOM word for
	// word, so a rule for it would style the element at rest.
	test("emits no rule for a middle word, which the browser reads whole", () => {
		const { classes } = read("a.html", `<div class="hover:{p-4 bg-brand-100 underline}"></div>`);
		expect(classes).not.toContain("bg-brand-100");
		expect(classes.filter((cls) => cls.includes("underline") || cls.includes("p-4"))).toEqual([]);
	});

	// A prefix the expander can't read still opens a brace the browser can't read.
	// Before, the words came out as plain classes, with nothing said.
	describe("reports it, and says only how to write it", () => {
		rows(
			[
				"data-[state=open]:{p-2 m-2}",
				"[&:hover]:{p-2 m-2}",
				"group-hover/item:{p-2 m-2}",
				"*:{p-2 m-2}",
				"!hover:{p-2 m-2}",
			].map((group) => [group, group] as const),
			(_name, group) => {
				const { authored, codes, warnings } = read(
					"a.html",
					`<div class="m-1 ${group} flex"></div>`,
				);
				expect(authored).toEqual(["m-1", "flex"]);
				expect(codes).toEqual(["RI-1413"]);
				expect(warnings[0]).toContain(`\`${group}\``);
				expect(warnings[0]).toContain("Write each class with its own prefix.");
			},
		);
	});

	// A mark the group's grammar does not take is no class either, and what is
	// not a group at all is read as the classes it writes.
	rows<readonly [list: string, authored: string[], codes: string[]]>(
		{
			"a second `!`, which is no class": ["hover:{p-4 p-2}!! m-1", ["m-1"], ["RI-1413"]],
			"a `!` before the brace, which opens no group": [
				"hover:!{p-4 p-2}",
				["hover", "p-4", "p-2"],
				[],
			],
			"the parenthesised form, which is `@apply`'s": [
				"hover:(p-4 p-2)!",
				["hover", "p-4", "p-2"],
				[],
			],
			"a `:{` in a value, which is the value's": ["content-[':{a_b}']", ["content-[':{a_b}']"], []],
		},
		(_name, [list, authored, codes]) => {
			const reading = read("a.html", `<div class="${list}"></div>`);
			expect(reading.authored).toEqual(authored);
			expect(reading.codes).toEqual(codes);
		},
	);

	describe("is reported in", () => {
		rows(
			{
				"a JSX attribute": ["a.tsx", `<div className="hover:{p-1 p-2} flex" />`],
				"a Vue binding's string": [
					"a.vue",
					`<template><div :class="'hover:{p-1 p-2} flex'" /></template>`,
				],
				"a helper's argument": ["a.ts", `const c = ri("hover:{p-1 p-2} flex");`],
				"a template literal's text": ["a.ts", "const c = cn(`hover:{p-1 p-2} flex`);"],
				"a safelist() argument": ["a.ts", `const c = safelist("hover:{p-1 p-2} flex");`],
			},
			(_name, [path, content]) => {
				const { authored, codes } = read(path, content);
				expect(authored).toEqual(["flex"]);
				expect(codes).toEqual(["RI-1413"]);
			},
		);
	});

	test("quotes back a long group in part, and offers no rewrite of it", () => {
		const group = `hover:{${"p-1 ".repeat(100)}}`;
		const { codes, warnings } = read("a.html", `<div class="${group}"></div>`);
		expect(codes).toEqual(["RI-1413"]);
		expect(warnings[0]).toContain(`\`${group.slice(0, 200)}...\``);
		expect(warnings[0]).toContain("Write each class with its own prefix.");
	});

	test("reads a brace that never closes as text", () => {
		const { authored, codes } = read("a.html", `<div class="hover:{p-1 p-2"></div>`);
		expect(authored).toEqual(["p-1", "p-2"]);
		expect(codes).toEqual([]);
	});

	test("reads past a group nested past the expander's depth", () => {
		const { authored, codes } = read(
			"a.html",
			`<div class="p-1 ${nest(MAX_VARIANT_GROUP_DEPTH + 1)}">`,
		);
		expect(authored).toEqual(["p-1"]);
		expect(codes).toEqual(["RI-1413"]);
	});

	// A file's text is read for whatever it holds, so a group there goes unsaid.
	// `no-unknown-class` and the build say nothing of any other class in a string
	// no class list holds either.
	describe("reads past it, and says nothing, in", () => {
		rows(
			{
				"a string no class list holds": ["a.ts", `const c = "hover:{p-1 p-2}";`],
				"a comment": ["a.html", `<!-- class="hover:{p-1 p-2}" -->`],
				"a Svelte expression a prefix runs into": ["a.svelte", `<div class="hover:{extra}"></div>`],
				prose: ["a.md", "Write `hover:{p-1 p-2}` as two classes."],
			},
			(_name, [path, content]) => {
				const { classes, codes } = read(path, content);
				expect(classes.filter((cls) => /p-\d|extra/.test(cls))).toEqual([]);
				expect(codes).toEqual([]);
			},
		);
	});

	// Expanded, these were `b:c:"flex a:gap-4"`: the first class of each string
	// survived, by its quote, and the rest were cut off under a prefix.
	describe("reads the strings of the object in", () => {
		rows(
			[
				[`const x = {a:{b:"flex gap-4"}};`, ["flex", "gap-4"]],
				["const x = {a:{b:`flex gap-4`}};", ["flex", "gap-4"]],
				[`const x = {a:{b:"flex",c:"gap-4"}};`, ["flex", "gap-4"]],
				[`const x = cond?a:{b:"flex gap-4"};`, ["flex", "gap-4"]],
			],
			(content, expected) => {
				const { classes, codes } = read("a.ts", content);
				expect(classes).toEqual(expect.arrayContaining(expected));
				expect(classes.filter((cls) => /:.*(flex|gap)/.test(cls))).toEqual([]);
				expect(codes).toEqual([]);
			},
		);
	});

	test("goes through unclosed and deep braces in one pass", () => {
		// A brace matched once per opening would take minutes on 100,000 of them.
		const text = "a:{".repeat(100_000);
		expect(read("a.html", `<div class="${text}"></div>`).codes).not.toContain("RI-1413");
		// Timed over the build's reading alone: `readFile`'s parity checks, run
		// per candidate, are no part of what is timed.
		expectLinear(
			"the class list of unclosed braces",
			(n) => `<div class="${"a:{".repeat(n)}"></div>`,
			(content) => buildClasses({ path: "a.html", content }),
			25_000,
		);
	});
});
