/**
 * A variant group inside `@apply` — `hover:( … )` — as the expander reads it
 * (directives/apply-groups.ts) and as every surface compiles it. The statement
 * reader that finds an `@apply` is apply-statement.test.ts.
 *
 * The parenthesised group is the canonical spelling: parentheses are an
 * ordinary component value, so the file parses under plain PostCSS with no
 * pre-pass. A brace opens a block to every CSS parser, so it is no group.
 */

import { describe, expect, test } from "vitest";
import { expandApplyBodyGroups } from "../../src/directives/apply-groups.js";
import { expandVariantGroups } from "../../src/editor/index.js";
import { DISCARD } from "../../src/report.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { hearing } from "../helpers/diagnostics.js";
import { runPostcss } from "../helpers/postcss.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { entry, quietProject } from "../helpers/test-project.js";

/** What the expander makes of one `@apply` body, and what it reported. */
function expanded(body: string) {
	const { value, codes } = hearing((report) => expandApplyBodyGroups(body, report));
	return { body: value, codes };
}

describe("expandApplyBodyGroups", () => {
	test("expands a parenthesised group exactly as the brace form expands in markup", () => {
		// The paren form is read by rewriting it to the brace form in place and
		// handing that to the markup expander, so the two can never disagree.
		expect(expanded("px-2 hover:(bg-red-500 underline) sm:(p-4 gap-2)")).toEqual({
			body: expandVariantGroups("px-2 hover:{bg-red-500 underline} sm:{p-4 gap-2}"),
			codes: [],
		});
	});

	test("reads a group after a character outside the Basic Multilingual Plane", () => {
		// The walk's offsets are UTF-16 code units, and so are the writes into the copy.
		expect(expanded("before:content-['🌀'] hover:(p-1 m-1)")).toEqual({
			body: "before:content-['🌀'] hover:p-1 hover:m-1",
			codes: [],
		});
	});

	test("nests a parenthesised group", () => {
		expect(expanded("px-2 sm:(hover:(underline) p-4)").body).toBe("px-2 sm:hover:underline sm:p-4");
	});

	test.each([
		// `supports-(display:grid)` has no colon before its paren, which is what
		// keeps it from reading as a group.
		"supports-(display:grid):flex",
		"p-[calc(1rem+2px)]",
		"not-supports-(display:grid):block",
		// An unclosed group is left alone rather than guessed at.
		"hover:(px-2 py-1",
		// The segment scan that finds a group prefix accepts `[\w@-]`, so a
		// bracketed variant opens no group.
		"[&:hover]:(px-2 py-1)",
	])("leaves %s as written", (input) => {
		expect(expanded(input)).toEqual({ body: input, codes: [] });
	});

	test.each([
		// The brace expander skips `[ … ]` wholesale, and the two forms have to
		// agree about where a group ends, or the same source expands differently
		// depending on which one it is written in.
		["an unbalanced paren inside a bracket", "hover:(p-[--x:(] gap-2)", "hover:{p-[--x:(] gap-2}"],
		["a bracket", "hover:(p-[calc(1rem)] gap-2)", "hover:{p-[calc(1rem)] gap-2}"],
	])("ends a group at its own paren, not at %s inside it", (_inside, parens, braces) => {
		expect(expanded(parens).body).toBe(expandVariantGroups(braces));
	});

	test("ends neither a bracket nor the group at a quoted `]`, in either form", () => {
		// The parenthesised form's matcher skipped a bracket to its first `]` and
		// did not read quotes, so the `]` in the string closed the bracket and the
		// group was left unexpanded — while the brace form expanded it.
		expect(expanded("sm:(content-['a]'] p-2)").body).toBe("sm:content-['a]'] sm:p-2");
		expect(expandVariantGroups("sm:{content-['a]'] p-2}")).toBe("sm:content-['a]'] sm:p-2");
	});

	// A `!` after a group is the group's, so every class in it is important —
	// it was the last member's alone. A nested group takes one of its own; a
	// member marked already keeps one. The same in the expander's braces and in
	// an `@apply` body's parentheses.
	test.each([
		["hover:{p-4 p-2}!", "hover:p-4! hover:p-2!"],
		["hover:{p-4! p-2}!", "hover:p-4! hover:p-2!"],
		["sm:{hover:{p-1 p-2}! m-1}", "sm:hover:p-1! sm:hover:p-2! sm:m-1"],
		["sm:{hover:{p-1 p-2} m-1}!", "sm:hover:p-1! sm:hover:p-2! sm:m-1!"],
		["hover:{p-4 p-2}!!", "hover:p-4! hover:p-2!!"],
		// A leading `!` is no syntax, and marks nothing.
		["!hover:{p-4 p-2}", "!hover:p-4 hover:p-2"],
	])("expands %s, marked important", (input, expected) => {
		expect(expandVariantGroups(input)).toBe(expected);
		expect(expandApplyBodyGroups(input.replaceAll("{", "(").replaceAll("}", ")"), DISCARD)).toBe(
			expected,
		);
	});

	test("opens a group after a non-ASCII or dotted prefix, as the expander does", () => {
		expect(expandApplyBodyGroups("café:(p-1 p-2)", DISCARD)).toBe("café:p-1 café:p-2");
		expect(expandApplyBodyGroups("café:(p-1 p-2)", DISCARD)).toBe(
			expandVariantGroups("café:{p-1 p-2}"),
		);
	});
});

describe("a variant group on each surface", () => {
	// A project with one page and no classes in it: every class compiled and
	// every warning raised comes from the CSS a test writes.
	const cwd = quietProject();
	const THEME = entry(`${BRAND_COLOR}\n@breakpoint { sm: 40rem; }\n`);

	test("expands under plain PostCSS, where a brace is a parse error", async () => {
		const { css, codes } = await runPostcss(
			`${THEME}.btn { @apply px-2 hover:(bg-brand-600 underline); }`,
			{ cwd },
		);
		expect(codes).toEqual([]);
		expect(css).toContain(".btn:hover");
		expect(css).toContain("var(--color-brand-600)");
		expect(css).toContain("text-decoration-line: underline");

		await expect(
			runPostcss(`${THEME}.btn { @apply px-2 hover:{bg-brand-600 underline}; }`, { cwd }),
		).rejects.toThrow(/Unknown word/);
	});

	test("a brace after a variant's colon ends the statement, and applies nothing", async () => {
		// Read by what never runs PostCSS, the statement stops at the brace and
		// `hover:` is a class nothing answers.
		const compiled = await compileStylesheet(
			`${THEME}.btn { @apply px-2 hover:{bg-brand-600 underline}; }`,
		);
		expect(compiled.classNames).not.toContain("hover:bg-brand-600");
	});

	test("reaches the compiler with no pre-pass, as the spelled-out classes do", async () => {
		// The parenthesised form reaches the compiler as the flat spelling does.
		const canonical = await compileStylesheet(
			`${BRAND_COLOR}\n.btn { @apply px-2 hover:(bg-brand-600 underline); }`,
		);
		const flat = await compileStylesheet(
			`${BRAND_COLOR}\n.btn { @apply px-2 hover:bg-brand-600 hover:underline; }`,
		);
		expect(canonical.classNames.sort()).toEqual(flat.classNames.sort());
		expect(canonical.classNames).toContain("hover:bg-brand-600");
	});
});
