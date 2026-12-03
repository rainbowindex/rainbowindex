/**
 * Tailwind's `--inset-shadow-*`, `--drop-shadow-*` and `--text-shadow-*`
 * tokens, which no theme namespace here reads, become one `@utility` each —
 * the block the engine compiles the same value to as the family's arbitrary
 * utility, which is also what the preset writes for Tailwind's own sizes.
 */

import { describe, expect, test } from "vitest";
import { shadowDeclarations, shadowKey } from "../../src/migrate/shadows.js";
import { expectMigrated, migrate } from "./helpers.js";

/** A `@theme` block of `theme` translated, held to a second run changing nothing. */
const migrateTheme = (theme: string) => migrate(`@theme {\n${theme}\n}\n`);

describe("a shadow-family token", () => {
	test("is a utility of its own, which resolves", () => {
		const result = migrateTheme("\t--drop-shadow-glow: 0 0 8px red;");
		expect(result.manual).toEqual([]);
		expect(result.css).toContain(
			[
				"@utility drop-shadow-glow {",
				"\t--ri-drop-shadow: drop-shadow(0 0 8px var(--ri-drop-shadow-color, red));",
			].join("\n"),
		);
		expect(result.translated).toContainEqual({ directive: "@utility", entries: 1 });
		expectMigrated(result.css, { resolves: ["drop-shadow-glow"] });
	});

	test("in each family, and bare", () => {
		const result = migrateTheme(
			[
				"\t--inset-shadow-hairline: inset 0 1px 0 rgb(0 0 0 / 0.1);",
				"\t--text-shadow-soft: 0 1px 2px rgb(0 0 0 / 0.2);",
				"\t--drop-shadow: 0 1px 1px black;",
			].join("\n"),
		);
		expect(result.manual).toEqual([]);
		for (const name of ["inset-shadow-hairline", "text-shadow-soft", "drop-shadow"]) {
			expect(result.css, name).toContain(`@utility ${name} {`);
		}
		expect(result.css).not.toContain(":root");
	});

	test("keeps an underscore of its own", () => {
		const result = migrateTheme("\t--text-shadow-brand: 0 1px 2px var(--brand_shadow);");
		expect(result.css).toContain("var(--ri-text-shadow-color, var(--brand_shadow))");
	});

	test("carries its comments, and the last declaration of a name wins", () => {
		const result = migrateTheme(
			[
				"\t/* The hero glow. */",
				"\t--drop-shadow-glow: 0 0 4px red;",
				"\t--drop-shadow-glow: 0 0 8px blue; /* brighter */",
			].join("\n"),
		);
		expect(result.css).toContain(
			"/* The hero glow. */\n@utility drop-shadow-glow { /* brighter */\n\t--ri-drop-shadow: drop-shadow(0 0 8px var(--ri-drop-shadow-color, blue));",
		);
		expect(result.css.match(/@utility drop-shadow-glow/g)).toHaveLength(1);
	});

	test("that no bracket can carry is a utility to write by hand", () => {
		const result = migrateTheme("\t/* note */\n\t--drop-shadow-loud: 0 0 8px [red];");
		expect(result.css).not.toContain("@utility drop-shadow-loud");
		expect(result.css).toContain("/* note */");
		expect(result.manual).toEqual([
			expect.objectContaining({
				found: "--drop-shadow-loud: 0 0 8px [red]",
				action: "Define `@utility drop-shadow-loud` by hand.",
			}),
		]);
	});

	test("with `!important` keeps its utility, without the flag, and says so", () => {
		const result = migrateTheme("\t--drop-shadow-loud: 0 0 8px red !important;");
		expect(result.css).toContain("@utility drop-shadow-loud {");
		expect(result.css).not.toContain("!important");
		expect(result.manual).toEqual([
			expect.objectContaining({
				found: "--drop-shadow-loud: 0 0 8px red !important",
				reason: expect.stringContaining("`!important`"),
			}),
		]);
		expectMigrated(result.css, { resolves: ["drop-shadow-loud"] });
	});

	test("cleared is still the clear of a family the preset ships as utilities", () => {
		const result = migrateTheme("\t--drop-shadow-md: initial;");
		expect(result.css).not.toContain("@utility");
		expect(result.manual).toEqual([
			expect.objectContaining({ found: "--drop-shadow-md: initial" }),
		]);
		expect(result.manual[0].reason).toContain("`drop-shadow-*` is an `@utility` family");
	});
});

describe("shadowKey", () => {
	test("names the family and the utility, ahead of the text namespace", () => {
		expect(shadowKey("--text-shadow-sm")).toEqual({
			family: "text-shadow",
			utility: "text-shadow-sm",
		});
		expect(shadowKey("--drop-shadow")).toEqual({ family: "drop-shadow", utility: "drop-shadow" });
		expect(shadowKey("--text-sm")).toBeNull();
		expect(shadowKey("--shadow-md")).toBeNull();
	});
});

describe("shadowDeclarations", () => {
	test("is what the engine emits for the arbitrary twin, or null for a value it cannot carry", () => {
		expect(shadowDeclarations("text-shadow", "0 1px 0 red")).toEqual([
			{ property: "text-shadow", value: "0 1px 0 var(--ri-text-shadow-color, red)" },
		]);
		expect(shadowDeclarations("drop-shadow", "0 0 1px [red]")).toBeNull();
	});
});
