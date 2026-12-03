/**
 * Whether a stylesheet is a Tailwind v4 entry the migrator reads
 * (migrate/detect.ts): what the entry itself says, kept apart from what the
 * project says, and a v3 config it reports rather than reads.
 */

import { describe, expect, test } from "vitest";
import { detectTailwind, isTailwindEntry, notAV4Entry } from "../../src/migrate/detect.js";

/** Why `css` is refused as an entry, beside the files `files` names, or null when it is not. */
const refusal = (css: string, files: readonly string[] = []): string | null =>
	notAV4Entry("app.css", css, detectTailwind({ css, files }));

describe("detection", () => {
	test("recognises a v4 entry by its import", () => {
		const detected = detectTailwind({ css: '@import "tailwindcss";' });
		expect(isTailwindEntry('@import "tailwindcss";')).toBe(true);
		expect(detected.entrySignals).toContain('@import "tailwindcss"');
	});

	test("recognises a v4 entry by @theme alone", () => {
		expect(isTailwindEntry("@theme { --color-brand: red; }")).toBe(true);
	});

	test("recognises the package, and keeps it apart from what the entry says", () => {
		// A Tailwind package says nothing about one stylesheet: the entry an
		// earlier run migrated sits in just such a project.
		const detected = detectTailwind({
			css: ".a { color: red; }",
			packageJson: { devDependencies: { "@tailwindcss/vite": "^4.0.0" } },
		});
		expect(detected.entrySignals).toEqual([]);
		expect(detected.projectSignals).toEqual(["@tailwindcss/vite in package.json"]);
	});

	test("reports a v3 config rather than trying to read it", () => {
		const detected = detectTailwind({
			css: '@import "tailwindcss";',
			files: ["package.json", "tailwind.config.ts"],
		});
		expect(detected.legacyConfig).toBe("tailwind.config.ts");
	});

	test("says no for a project that is not Tailwind", () => {
		expect(isTailwindEntry('@import "rainbowindex";')).toBe(false);
	});

	test("a mention inside a comment is not a signal", () => {
		expect(isTailwindEntry('/* was @import "tailwindcss"; */')).toBe(false);
	});

	test.each([
		'.a::before { content: "@theme"; }',
		'.a::before { content: "@custom-variant"; }',
		"@theme-foo {}",
		"@custom-variant-x {}",
	])("`%s` is not a signal: only an at-rule of that name is", (css) => {
		expect(isTailwindEntry(css)).toBe(false);
	});

	test("reads an at-rule of a Tailwind name at any depth", () => {
		expect(isTailwindEntry("@layer x { @theme { --color-brand: red; } }")).toBe(true);
	});

	test("reads the v3 directives as at-rules", () => {
		expect(refusal("@tailwind base;\n@tailwind utilities;")).toContain(
			"is a Tailwind v3 entry (`@tailwind` directives)",
		);
		for (const css of [
			'.a::before { content: "@tailwind base"; }',
			"@tailwind-foo base;",
			"@tailwind screens;",
		]) {
			expect(refusal(css), css).toContain("doesn't look like a Tailwind v4 entry");
		}
		expect(refusal(".a { color: red; }", ["tailwind.config.js"])).toContain(
			"is a Tailwind v3 entry (`tailwind.config.js`)",
		);
		expect(refusal('@import "tailwindcss";')).toBeNull();
	});
});
