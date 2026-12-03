/**
 * A brace group where a class list is read. A class list has no groups: the
 * browser reads it word by word and nothing rewrites it, so the token scan
 * reports a brace group there (RI-1413), with the classes to write, and reads
 * past it (scanner/token-scan.ts). A file's text is read for whatever it holds,
 * so a group there goes unsaid. The expander that writes the fix is
 * directives/variant-groups.ts, whose suite is variant-groups.test.ts.
 */

import { describe, expect, test } from "vitest";
import { authoredCandidates } from "../../src/scanner/candidates.js";
import { MAX_VARIANT_GROUP_DEPTH } from "../../src/directives/variant-groups.js";
import { classesOf, readFile } from "../helpers/candidates.js";
import { expectLinear } from "../helpers/linear.js";
import { spanText } from "../helpers/spans.js";

/** `depth` groups, each the only member of the one around it, around `x`. */
const nest = (depth: number): string => `${"a:{".repeat(depth)}x${"}".repeat(depth)}`;

describe("a brace group where a class list is read", () => {
	/**
	 * What reading `content` at `path` yields: every word the build reads, the
	 * ones it reads as an author's classes, and what it reported.
	 */
	function read(path: string, content: string) {
		// Both readings, held to one another (`readFile`); the editor's alone says
		// where, and the span is the text the message quotes.
		const { classes: words, found, codes, warnings } = readFile({ path, content });
		for (const diagnostic of found) {
			if (diagnostic.code !== "RI-1413") continue;
			expect(diagnostic.message).toContain(spanText(content, diagnostic).slice(0, 200));
		}
		const classes = authoredCandidates({ path, content }).map(({ value }) => value);
		return { words: [...words], classes, codes, messages: warnings };
	}

	test.each([
		["one level", "hover:{underline p-4}", "hover:underline hover:p-4"],
		["chained", "sm:hover:{flex}", "sm:hover:flex"],
		["nested", "sm:{hover:{a b} c}", "sm:hover:a sm:hover:b sm:c"],
		["marked", "hover:{p-4 p-2}!", "hover:p-4! hover:p-2!"],
	])("%s: reports it with the classes to write, and reads none of it", (_name, group, fix) => {
		const { classes, codes, messages } = read("a.html", `<div class="${group} flex"></div>`);
		expect(classes).toEqual(["flex"]);
		expect(codes).toEqual(["RI-1413"]);
		expect(messages[0]).toContain(`\`${group}\``);
		expect(messages[0]).toContain(`Write \`${fix}\`.`);
		expect(messages[0]).toMatch(/^\[RI-1413\] a\.html:/);
	});

	// `hover:{p-4 bg-brand-100 underline}` puts `bg-brand-100` in the DOM word for
	// word, so a rule for it would style the element at rest.
	test("emits no rule for a middle word, which the browser reads whole", () => {
		const { words } = read("a.html", `<div class="hover:{p-4 bg-brand-100 underline}"></div>`);
		expect(words).not.toContain("bg-brand-100");
		expect(words.filter((word) => word.includes("underline") || word.includes("p-4"))).toEqual([]);
	});

	// A prefix the expander can't read still opens a brace the browser can't read.
	// Before, the words came out as plain classes, with nothing said.
	test.each([
		"data-[state=open]:{p-2 m-2}",
		"[&:hover]:{p-2 m-2}",
		"group-hover/item:{p-2 m-2}",
		"*:{p-2 m-2}",
		"!hover:{p-2 m-2}",
	])("%s: reports it, and says only how to write it", (group) => {
		const { classes, codes, messages } = read("a.html", `<div class="${group} flex"></div>`);
		expect(classes).toEqual(["flex"]);
		expect(codes).toEqual(["RI-1413"]);
		expect(messages[0]).toContain(`\`${group}\``);
		expect(messages[0]).toContain("Write each class with its own prefix.");
	});

	test.each([
		["a JSX attribute", "a.tsx", `<div className="hover:{p-1 p-2} flex" />`],
		[
			"a Vue binding's string",
			"a.vue",
			`<template><div :class="'hover:{p-1 p-2} flex'" /></template>`,
		],
		["a helper's argument", "a.ts", `const c = ri("hover:{p-1 p-2} flex");`],
		["a template literal's text", "a.ts", "const c = cn(`hover:{p-1 p-2} flex`);"],
		["a safelist() argument", "a.ts", `const c = safelist("hover:{p-1 p-2} flex");`],
	])("is reported in %s", (_name, path, content) => {
		const { classes, codes } = read(path, content);
		expect(classes).toEqual(["flex"]);
		expect(codes).toEqual(["RI-1413"]);
	});

	test("quotes back a long group in part, and offers no rewrite of it", () => {
		const group = `hover:{${"p-1 ".repeat(100)}}`;
		const { codes, messages } = read("a.html", `<div class="${group}"></div>`);
		expect(codes).toEqual(["RI-1413"]);
		expect(messages[0]).toContain(`\`${group.slice(0, 200)}...\``);
		expect(messages[0]).toContain("Write each class with its own prefix.");
	});

	test("reads a brace that never closes as text", () => {
		const { classes, codes } = read("a.html", `<div class="hover:{p-1 p-2"></div>`);
		expect(classes).toEqual(["p-1", "p-2"]);
		expect(codes).toEqual([]);
	});

	test("reads past a group nested past the expander's depth", () => {
		const { classes, codes } = read(
			"a.html",
			`<div class="p-1 ${nest(MAX_VARIANT_GROUP_DEPTH + 1)}">`,
		);
		expect(classes).toEqual(["p-1"]);
		expect(codes).toEqual(["RI-1413"]);
	});

	// A file's text is read for whatever it holds, so a group there goes unsaid.
	// `no-unknown-class` and the build say nothing of any other class in a string
	// no class list holds either.
	test.each([
		["a string no class list holds", "a.ts", `const c = "hover:{p-1 p-2}";`],
		["a comment", "a.html", `<!-- class="hover:{p-1 p-2}" -->`],
		["a Svelte expression a prefix runs into", "a.svelte", `<div class="hover:{extra}"></div>`],
		["prose", "a.md", "Write `hover:{p-1 p-2}` as two classes."],
	])("reads past it in %s, and says nothing", (_name, path, content) => {
		const { words, codes } = read(path, content);
		expect(words.filter((word) => /p-\d|extra/.test(word))).toEqual([]);
		expect(codes).toEqual([]);
	});

	// Expanded, these were `b:c:"flex a:gap-4"`: the first class of each string
	// survived, by its quote, and the rest were cut off under a prefix.
	test.each([
		[`const x = {a:{b:"flex gap-4"}};`, ["flex", "gap-4"]],
		["const x = {a:{b:`flex gap-4`}};", ["flex", "gap-4"]],
		[`const x = {a:{b:"flex",c:"gap-4"}};`, ["flex", "gap-4"]],
		[`const x = cond?a:{b:"flex gap-4"};`, ["flex", "gap-4"]],
	])("reads the strings of the object in %s", (content, expected) => {
		const { words, codes } = read("a.ts", content);
		expect(words).toEqual(expect.arrayContaining(expected));
		expect(words.filter((word) => /:.*(flex|gap)/.test(word))).toEqual([]);
		expect(codes).toEqual([]);
	});

	test("goes through unclosed and deep braces in one pass", () => {
		// A brace matched once per opening would take minutes on 100,000 of them.
		const text = "a:{".repeat(100_000);
		expect(read("a.html", `<div class="${text}"></div>`).codes).not.toContain("RI-1413");
		expectLinear(
			"the class list of unclosed braces",
			(n) => `<div class="${"a:{".repeat(n)}"></div>`,
			(content) => classesOf("a.html", content),
			25_000,
		);
	});
});
