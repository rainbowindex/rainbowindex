/**
 * The imports and leading statements of a migrated entry (migrate/imports.ts,
 * migrate/statements.ts): the Tailwind import replaced by the header — the
 * activation import and the preset — every option on it reported, and the
 * statements CSS reads only at the top of a file kept there.
 */

import { describe, expect, test } from "vitest";
import { detectTailwind } from "../../src/migrate/detect.js";
import { hasUnreadImport } from "../../src/migrate/imports.js";
import { codesOf } from "../helpers/diagnostics.js";
import { ACTIVATE } from "../helpers/test-project.js";
import { expectMigrated, inspectorFor, migrate, expectActionable } from "./helpers.js";

describe("the activation import", () => {
	test("the activation import is replaced, and the preset is added", () => {
		const result = migrate('@import "tailwindcss";\n.a { color: red; }');
		expect(result.css).toContain('@import "rainbowindex";');
		expect(result.css).toContain('@import "rainbowindex/tailwind.css";');
		expect(result.css).not.toContain('@import "tailwindcss"');
	});
});

describe("@import", () => {
	test("each option on the Tailwind import is reported", () => {
		const result = migrate(
			'@import "tailwindcss" prefix(tw) important source("../src") theme(static);',
		);
		expect(result.manual.map((step) => step.found)).toEqual([
			'@import "tailwindcss" prefix(tw)',
			'@import "tailwindcss" important',
			'@import "tailwindcss" source("../src")',
			'@import "tailwindcss" theme(static)',
		]);
		expectActionable(result);
		expect(result.css).not.toContain("tailwindcss");
	});

	test("Tailwind's split imports are replaced, and a left-out preflight stays out", () => {
		const input = `@layer theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
@theme { --color-brand: oklch(0.6 0.2 250); }`;
		expect(detectTailwind({ css: input }).entrySignals).toContain('@import "tailwindcss"');
		const result = migrate(input);
		expect(result.css).not.toContain('"tailwindcss/');
		expect(result.css).toContain("@preflight off;");
		expect(Object.values(inspectorFor(result.css).analysis.theme.preflight)).not.toContain(true);
	});

	test("split imports that include the preflight keep it on", () => {
		const result = migrate(
			'@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/preflight.css" layer(base);\n@import "tailwindcss/utilities.css" layer(utilities);',
		);
		expect(result.css).not.toContain("@preflight");
	});

	test.each(["rainbowindex", "rainbowindex/index.css", "rainbowindex/tailwind.css"])(
		'`@import "%s"` is the header\'s own, so a re-run writes the header once',
		(specifier) => {
			const result = migrate(`@import "${specifier}";\n@theme { --color-brand: red; }`);
			expect(result.css.match(/@import /g)).toHaveLength(2);
			expect(result.css).toContain('@import "rainbowindex";');
			expect(result.css).toContain('@import "rainbowindex/tailwind.css";');
		},
	);

	test("the project's other imports move up under the header, where CSS reads them", () => {
		const result = migrate(`@import "tailwindcss";
@import "tw-animate-css";
@theme { --color-brand: oklch(0.6 0.2 250); }
@import "rainbowindex/themes/neutral.css";`);
		const lines = result.css.split("\n");
		const firstBlock = lines.findIndex((line) => line.startsWith("@color"));
		expect(lines.indexOf('@import "tw-animate-css";')).toBeLessThan(firstBlock);
		// A `rainbowindex/…` import that is not the header's own is the project's.
		expect(lines.indexOf('@import "rainbowindex/themes/neutral.css";')).toBeLessThan(firstBlock);
	});
});

describe("statements that lead the file", () => {
	// CSS reads `@charset` only as the first thing in a file, and a `@layer`
	// statement sets the cascade order where it stands. Carried after the
	// directive blocks, the first was invalid and the second came after the
	// layers the blocks' output declares.
	test("`@charset` and a layer order stay on top, ahead of the header", () => {
		const input = `@charset "utf-8";
@layer theme, base, components, utilities;
@import "tailwindcss";

@theme {
	--color-brand: oklch(0.6 0.2 250);
}

@layer components {
	.card { padding: 1rem; }
}
`;
		const result = migrate(input);
		expect(
			result.css.startsWith(
				'@charset "utf-8";\n@layer theme, base, components, utilities;\n@import "rainbowindex";',
			),
		).toBe(true);
		expect(result.css.match(/@charset/g)).toHaveLength(1);
		// A layer block is a rule, and stays where it was, after the theme.
		expect(result.css.indexOf("@layer components {")).toBeGreaterThan(
			result.css.indexOf("@color {"),
		);
		expectMigrated(result.css);
	});

	test("a license header stays above them", () => {
		const result = migrate(`/*! Copyright ACME */
@charset "utf-8";
@import "tailwindcss";
@theme { --color-brand: red; }`);
		expect(
			result.css.startsWith('/*! Copyright ACME */\n@charset "utf-8";\n@import "rainbowindex";'),
		).toBe(true);
	});

	test("the header goes where the imports begin, and the file's own imports keep their order", () => {
		const result = migrate(`@layer reset, app;
@import "./reset.css" layer(reset);
@import "tailwindcss";
@theme { --color-brand: red; }
@import "./late.css";`);
		expect(
			result.css.startsWith(`@layer reset, app;
@import "rainbowindex";`),
		).toBe(true);
		const at = (text: string) => result.css.indexOf(text);
		expect(at('@import "./reset.css" layer(reset);')).toBeGreaterThan(
			at('@import "rainbowindex/tailwind.css";'),
		);
		expect(at('@import "./late.css";')).toBeGreaterThan(at('@import "./reset.css"'));
		expect(at('@import "./late.css";')).toBeLessThan(at("@color {"));
	});

	test("a layer statement after the first rule is the file's, and stays where it was", () => {
		const result = migrate(`@import "tailwindcss";
.a { color: red; }
@layer late;
.b { color: blue; }`);
		expect(result.css.indexOf("@layer late;")).toBeGreaterThan(result.css.indexOf(".a {"));
		expect(result.css.indexOf("@layer late;")).toBeLessThan(result.css.indexOf(".b {"));
	});

	test("a layer statement of one name is kept, and reported for the warning it now draws", () => {
		// Plain CSS under Tailwind. Here one name alone is also the removed spelling
		// of `@cascade`, which means something else: every generated rule in that
		// layer. So it stays what it was, and a person hears about RI-1046.
		const result = migrate(`@import "tailwindcss";
.a { color: red; }
@layer late;
.b { color: blue; }`);
		expect(result.css).toContain("@layer late;");
		expect(result.css).not.toContain("@cascade");
		expect(result.manual).toEqual([
			expect.objectContaining({
				found: "@layer late;",
				reason: expect.stringContaining("one name on its own"),
			}),
		]);
		const { analysis } = expectMigrated(result.css, { clean: false });
		expect(codesOf(analysis)).toEqual(["RI-1046"]);
	});

	test("a layer statement that lists its names draws no warning, and needs no one", () => {
		const result = migrate("@layer a, b;\n.a { color: red; }");
		expect(result.manual).toEqual([]);
		expectMigrated(result.css);
	});
});

describe("an import inlined text still names", () => {
	// The text the CLI asks about is the inliner's output (project/imports.ts),
	// so an `@import` left in it is one nobody read — in any case, as the inliner
	// reads one: `@IMPORT` is an import to it too.
	test.each([
		["a project stylesheet", '@import "./missing.css";\n', true],
		["one written in capitals", '@IMPORT "./missing.css";\n', true],
		["a remote stylesheet", '@import url("https://example.com/a.css");\n', true],
		["Tailwind's own stylesheet, skipped on purpose", '@import "tailwindcss";\n', false],
		["the activation marker", ACTIVATE, false],
		["none at all", ".a { color: red; }\n", false],
		["an import in a comment", '/* @import "./missing.css"; */\n', false],
	])("%s", (_what, css, unread) => {
		expect(hasUnreadImport(css)).toBe(unread);
	});
});
