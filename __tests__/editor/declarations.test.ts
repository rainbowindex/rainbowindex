/**
 * Where a stylesheet declares each name (editor/declarations.ts): what Go to
 * Definition and Rename land on, read as the directive parser reads the
 * stylesheet — never inside a comment or a string, a block a scale lifts
 * named as the utility it defines.
 */

import { describe, expect, test } from "vitest";
import { type DeclarationSite, declarationSites } from "../../src/editor/declarations.js";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";

/** Each site as `kind directive name = text at its span`. */
const sites = (css: string) =>
	declarationSites(css).map(
		({ kind, directive, name, span }: DeclarationSite) =>
			`${kind} @${directive} ${name} = ${css.slice(span[0], span[1])}`,
	);

describe("declarationSites", () => {
	test("finds a named `@utility` and a `@custom` variant by their prelude", () => {
		const css =
			"@utility card {\n\tpadding: 1rem;\n}\n@utility tab-* {\n\ttab-size: var(--value);\n}\n@custom pointer (&:hover);\n";
		expect(sites(css)).toEqual([
			"utility @utility card = card",
			"utility @utility tab = tab",
			"variant @custom pointer = pointer",
		]);
	});

	test("finds each block of a `@utility` group", () => {
		const css = "@utility {\n\tcard {\n\t\tpadding: 1rem;\n\t}\n\tchip {\n\t\tgap: 0;\n\t}\n}\n";
		expect(sites(css)).toEqual(["utility @utility card = card", "utility @utility chip = chip"]);
	});

	test("names a block a scale lifts as the utility it defines, and its tokens as tokens", () => {
		const css = "@rounded {\n\tcard: 1.25rem;\n\troof-\\* {\n\t\tborder-radius: 1px;\n\t}\n}\n";
		expect(sites(css)).toEqual([
			"token @rounded card = card",
			"utility @rounded rounded-roof = roof",
		]);
		// The names are the theme's: the lifted block is the theme's utility.
		const { theme } = analyzeProjectCSS(css);
		expect(theme.customUtilities.map(({ name }) => name)).toEqual(["rounded-roof"]);
		expect(Object.keys(theme.radii)).toContain("card");
	});

	test("finds a colour's entry in either form, and no option of `@color dark`", () => {
		const css =
			"@color {\n\tbrand: 0.18 330;\n\tink {\n\t\tlight: #111;\n\t\tdark: #eee;\n\t}\n}\n@color dark {\n\tmode: media;\n}\n";
		expect(sites(css)).toEqual(["token @color brand = brand", "token @color ink = ink"]);
	});

	test("declares nothing in a comment or a string", () => {
		const css =
			'/* @utility ghost { a: b; } */\n.a { content: "@utility ghost {}"; }\n@shadow {\n\t/* soft: 0 0 1px; */\n\tcard: 0 1px 2px #000;\n}\n';
		expect(sites(css)).toEqual(["token @shadow card = card"]);
	});

	test("declares nothing for a body of options", () => {
		expect(sites("@spacing {\n\tbase: 0.5rem;\n}\n@preflight off;\n")).toEqual([]);
	});
});
