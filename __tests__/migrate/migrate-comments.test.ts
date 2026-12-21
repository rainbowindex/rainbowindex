/**
 * Comments through the migration: a license header stays on top, a comment
 * travels with the token or statement directly below it, and a note set off on
 * its own stays where it was.
 */

import { describe, expect, test } from "vitest";
import { expectInOrder } from "../helpers/kit/order.js";
import { occurrences } from "../helpers/kit/text.js";
import { expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("comments", () => {
	test("a license header stays on top, and the rules keep their comments as written", () => {
		const result = migrate(`/*! Copyright ACME */
@import "tailwindcss";

/* Buttons: keep in sync with Figma frame 12 */
.btn {
  padding: 1rem; /* 16px, see DS-42 */
}
`);
		expect(result.css.startsWith("/*! Copyright ACME */\n")).toBe(true);
		expect(result.css).toContain(
			"/* Buttons: keep in sync with Figma frame 12 */\n.btn {\n  padding: 1rem; /* 16px, see DS-42 */\n}",
		);
	});

	test("a comment in @theme travels with its token", () => {
		const result = migrate(`@theme {
	/* Brand */
	--color-brand-500: oklch(0.6 0.2 330); /* primary */
	--text-hero: 3rem;
	--text-hero--line-height: 1.1; /* tight */
	--container-prose: 40rem; /* no counterpart */
	/* the end */
}`);
		expect(result.css).toContain(
			"@color {\n\t/* Brand */\n\tbrand-500: oklch(0.6 0.2 330); /* primary */\n}",
		);
		expect(result.css).toContain("@text {\n\thero: 3rem, 1.1; /* tight */\n}");
		expect(result.css).toContain("/* no counterpart */\n/* the end */");
		expectMigrated(result.css);
	});

	// A comment directly above a statement is about that statement. Left where
	// the statement was, it described whatever came next — or, at the end of the
	// file, nothing.
	test("a comment above a variant goes with what the variant becomes", () => {
		const result = migrate(`@import "tailwindcss";

@theme {
  --color-brand-500: oklch(0.55 0.2 265);
}

/* Rewritten to a @color variant — the class names keep working. */
@custom-variant dark (&:where(.dark, .dark *));

/* Hover or focus. */
@custom-variant hocus (&:hover, &:focus);
`);
		expect(result.css).toContain(
			"/* Rewritten to a @color variant — the class names keep working. */\n/* `dark:` follows `.dark`, as it did under Tailwind. */\n@color dark {",
		);
		expect(result.css).toContain("/* Hover or focus. */\n@custom hocus (&:hover, &:focus);");
		expect(occurrences(result.css, "Rewritten to a @color variant")).toBe(1);
		expect(result.css.trimEnd().endsWith("*/")).toBe(false);
		expectMigrated(result.css);
	});

	test("a comment above @theme goes with its first token", () => {
		const result = migrate(`@import "tailwindcss";

/* Brand palette, from Figma. */
@theme {
	--color-brand: oklch(0.6 0.2 250);
	--font-display: "Satoshi", sans-serif;
}

.a { color: red; }
`);
		expect(result.css).toContain(
			"@color {\n\t/* Brand palette, from Figma. */\n\tbrand: oklch(0.6 0.2 250);\n}",
		);
		expect(occurrences(result.css, "Brand palette")).toBe(1);
		expectMigrated(result.css);
	});

	test("a comment above an import that moves up moves with it", () => {
		const result = migrate(`@import "tailwindcss";
@theme { --color-brand: red; }
/* Animations for the dialog. */
@import "tw-animate-css";
.a { color: red; }`);
		expect(result.css).toContain('/* Animations for the dialog. */\n@import "tw-animate-css";');
		expectInOrder(result.css, ["Animations for the dialog", "@color {"]);
	});

	test("a comment above a statement that is dropped goes with it", () => {
		const result = migrate(`@import "tailwindcss";
/* Prose styles for the blog. */
@plugin "@tailwindcss/typography";
.a { color: red; }`);
		expect(result.css).not.toContain("Prose styles for the blog");
		expectSteps(result, [{ found: '@plugin "@tailwindcss/typography"', kind: "at-rule/plugin" }]);
	});

	test("a note on a statement's own line, and a heading set off by a blank line, stay where they were", () => {
		const result = migrate(`@import "tailwindcss";
.a { color: red; } /* red on purpose */
@custom-variant hocus (&:hover, &:focus);

/* Section: cards */

@custom-variant stylus (@media (pointer: fine));
.card { padding: 1rem; }`);
		expect(result.css).toContain(".a { color: red; } /* red on purpose */");
		expect(result.css).toContain("/* Section: cards */\n\n.card { padding: 1rem; }");
		expect(result.css).toContain(
			"@custom hocus (&:hover, &:focus);\n@custom stylus (@media (pointer: fine));",
		);
	});

	test("a file that opens with a rule it keeps keeps that rule's comment beside it", () => {
		const result = migrate(`/* The landing page grid. */
.grid-landing { display: grid; }
@custom-variant hocus (&:hover, &:focus);`);
		expect(result.css.startsWith('@import "rainbowindex";')).toBe(true);
		expect(result.css).toContain("/* The landing page grid. */\n.grid-landing { display: grid; }");
	});

	test("a `@source` with no counterpart goes out with its comment", () => {
		const result = migrate(`@import "tailwindcss";
/* Keep the container class out. */
@source not inline("container");
.a { color: red; }`);
		expect(result.css).not.toContain("Keep the container class out");
		expectSteps(result, [{ found: '@source not inline("container")', kind: "source/not-inline" }]);
	});
});
