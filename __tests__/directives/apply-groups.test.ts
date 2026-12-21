/**
 * A variant group inside `@apply` — `hover:( … )` — where its parenthesised
 * spelling asks something the brace form does not, and as every surface
 * compiles it.
 *
 * The parenthesised group is the canonical spelling: parentheses are an
 * ordinary component value, so the file parses under plain PostCSS with no
 * pre-pass. A brace opens a block to every CSS parser, so it is no group.
 */

import { describe, expect, test } from "vitest";
import { expandApplyBodyGroups } from "../../src/directives/apply-groups.js";
import { expandVariantGroups } from "../../src/editor/index.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import { runPostcss } from "../helpers/engine/postcss.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry, quietProject } from "../helpers/fs/test-project.js";

/** What the expander makes of one `@apply` body, and what it reported. */
function expanded(body: string) {
	const { value, codes } = hearing((report) => expandApplyBodyGroups(body, report));
	return { body: value, codes };
}

describe("expandApplyBodyGroups", () => {
	test("reads a group after a character outside the Basic Multilingual Plane", () => {
		// The walk's offsets are UTF-16 code units, and so are the writes into the copy.
		expect(expanded("before:content-['🌀'] hover:(p-1 m-1)")).toEqual({
			body: "before:content-['🌀'] hover:p-1 hover:m-1",
			codes: [],
		});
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
		expect(expanded(parens)).toEqual({ body: expandVariantGroups(braces), codes: [] });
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
