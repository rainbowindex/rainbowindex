/**
 * The bare key of a scale, in the spelling a formatter keeps.
 *
 * `@rounded { DEFAULT: … }` is what a bare `rounded` reads, and the same key in
 * `@shadow` and `@blur` is what `shadow` and `blur` read. Biome, Prettier and
 * Oxfmt each fold `DEFAULT:` to `default:` (golden/formatted.test.ts), which
 * unbinds the bare class with no warning — and the 1.0 gate is a directive
 * file that formats with no ignore rule (docs/stability.md). `--DEFAULT` is the
 * spelling all three keep: a name with two leading dashes is a custom
 * property's, case and all. Both spellings are the one key the theme holds,
 * `DEFAULT`, so `--rounded-DEFAULT` and every reader of the scale stay as they
 * are.
 */

import * as prettier from "prettier";
import { describe, expect, it } from "vitest";
import { scaleRecord } from "../../src/theme/scales.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { themeOf } from "../helpers/engine/theme.js";

/** Each scale with a bare class, and a value its utility takes. */
const BARE = [
	["rounded", "4px"],
	["shadow", "0 1px 2px red"],
	["blur", "8px"],
] as const;

/** Whether `css` holds the bare class's own rule. */
const ruleFor = (css: string, directive: string) =>
	new RegExp(`(^|\\n)\\.${directive}\\s*\\{`).test(css);

describe("a scale's bare key", () => {
	it.each(BARE)(
		"is `--DEFAULT` or `DEFAULT` in @%s, and no warning either way",
		async (directive, value) => {
			for (const key of ["--DEFAULT", "DEFAULT"]) {
				const { css, codes } = await compileStylesheet(
					entry(`@${directive} { ${key}: ${value}; }\n`),
					[directive],
				);
				expect({ key, codes, rule: ruleFor(css, directive) }).toEqual({
					key,
					codes: [],
					rule: true,
				});
			}
		},
	);

	it.each(BARE)(
		"is held under one name in @%s, whichever spelling wrote it",
		(directive, value) => {
			const scale = scaleRecord(themeOf(`@${directive} { --DEFAULT: ${value}; }`), directive);
			expect(Object.keys(scale).filter((key) => key.includes("DEFAULT"))).toEqual(["DEFAULT"]);
		},
	);

	it.each(BARE)("is removed by `--DEFAULT: initial` in @%s", async (directive, value) => {
		const { css, codes } = await compileStylesheet(
			entry(`@${directive} { DEFAULT: ${value}; }\n@${directive} { --DEFAULT: initial; }\n`),
			[directive],
		);
		expect({ codes, rule: ruleFor(css, directive) }).toEqual({ codes: [], rule: false });
	});

	// Every row that merges names reads the bare key from the one place the
	// resolver normalizes a body's keys, `@color` and `@animate` included.
	it.each([
		["a declaration", "--DEFAULT: oklch(0.6 0.1 200);"],
		["a block", "--DEFAULT { value: oklch(0.6 0.1 200); }"],
	])("is one key to @color, declared as %s and removed", (_form, entry) => {
		expect(Object.keys(themeOf(`@color { ${entry} }`).colors)).toContain("DEFAULT");
		const removed = themeOf(`@color { ${entry} }\n@color { --DEFAULT: initial; }`);
		expect(Object.keys(removed.colors).filter((key) => key.includes("DEFAULT"))).toEqual([]);
	});

	it("leaves `@rounded`'s own `--` option to the option", async () => {
		// `--corner-scale` is the shape's compensation; only `--DEFAULT` is a radius.
		const { codes } = await compileStylesheet(
			entry("@rounded squircle { --DEFAULT: 4px; --corner-scale: 1.2; }\n"),
			["rounded"],
		);
		expect(codes).toEqual([]);
	});

	it("is written as a formatter keeps it", async () => {
		const source = "@rounded {\n\t--DEFAULT: 0.25rem;\n\tlg: 0.5rem;\n}\n";
		expect(await prettier.format(source, { parser: "css" })).toContain("--DEFAULT: 0.25rem;");
		expect(
			await prettier.format("@rounded {\n\tDEFAULT: 0.25rem;\n}\n", { parser: "css" }),
		).not.toContain("DEFAULT:");
	});
});
