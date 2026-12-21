/**
 * Where a stylesheet declares each name (editor/declarations.ts): what Go to
 * Definition and Rename land on, read as the directive parser reads the
 * stylesheet — never inside a comment or a string, a block a scale lifts
 * named as the utility it defines.
 */

import { describe, expect, test } from "vitest";
import { type DeclarationSite, declarationSites } from "../../src/editor/declarations.js";
import { isEntriesBody } from "../../src/directives/foundation.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { SCALE_VALUES, type ValueScaleDirective } from "../helpers/fixtures/directive-samples.js";
import { spanned } from "../helpers/kit/spans.js";
import { themeOf } from "../helpers/engine/theme.js";

/** Each site as `kind directive name = text at its span`. */
const sites = (css: string) =>
	declarationSites(css).map(
		({ kind, directive, name, span }: DeclarationSite) =>
			`${kind} @${directive} ${name} = ${spanned(css, span)}`,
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
		const theme = themeOf(css);
		expect(theme.customUtilities.map(({ name }) => name)).toEqual(["rounded-roof"]);
		expect(Object.keys(theme.radii)).toContain("card");
	});

	test("finds a colour's entry in either form, and no option of `@color dark`", () => {
		const css =
			"@color {\n\tbrand: 0.18 330;\n\tink {\n\t\tlight: #111;\n\t\tdark: #eee;\n\t}\n}\n@color dark {\n\tmode: media;\n}\n";
		expect(sites(css)).toEqual(["token @color brand = brand", "token @color ink = ink"]);
	});

	test("spans a token's value, and the two halves of a light / dark pair", () => {
		const css = "@color {\n\tbrand: 0.18 330;\n\tink: black / white;\n}\n";
		expect(
			declarationSites(css).map(({ name, value, halves }) => [
				name,
				spanned(css, value),
				halves?.map((half) => spanned(css, half)),
			]),
		).toEqual([
			["brand", "0.18 330", undefined],
			["ink", "black / white", ["black", "white"]],
		]);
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

/**
 * Each name the theme of `css` holds that the theme of no directive does not,
 * as `kind name`: a key a record gained is a token, and a custom utility a
 * utility.
 */
function heldNames(css: string): string[] {
	// What a sample writes that the theme skips is skipped on purpose, and said
	// so: a block's name it refuses, a key a body of options does not take.
	const theme = themeOf(css, { expecting: ["RI-1035", "RI-1054"] });
	const base = themeOf();
	const tokens = Object.entries(theme).flatMap(([field, value]) => {
		if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
		const before = base[field as keyof ResolvedTheme] as object;
		return Object.keys(value)
			.filter((key) => !Object.hasOwn(before, key))
			.map((key) => `token ${key}`);
	});
	return [...tokens, ...theme.customUtilities.map(({ name }) => `utility ${name}`)].sort();
}

/** Each site's `kind name`. */
const siteNames = (css: string): string[] =>
	declarationSites(css)
		.map(({ kind, name }) => `${kind} ${name}`)
		.sort();

describe("declarationSites names what the theme holds", () => {
	// One body per directive sample: its entry, the bare key as every formatter
	// writes it, and — where the body lifts blocks into utilities — one block it
	// lifts, one whose star is bare and one whose name no class can carry, both
	// of which the theme skips.
	const sheet = (directive: ValueScaleDirective): string => {
		const value = SCALE_VALUES[directive];
		const { body } = DIRECTIVES[directive];
		const lifts = isEntriesBody(body) && body.utilityBlocks !== null;
		const blocks = lifts
			? "\troof-\\* {\n\t\tcolor: red;\n\t}\n\tstar-* {\n\t\tcolor: red;\n\t}\n\tBad.name {\n\t\tcolor: red;\n\t}\n"
			: "";
		return `@${directive} {\n\tprobe: ${value};\n\t--DEFAULT: ${value};\n${blocks}}\n`;
	};

	for (const directive of Object.keys(SCALE_VALUES) as ValueScaleDirective[]) {
		test(`@${directive}`, () => {
			const css = sheet(directive);
			expect(siteNames(css)).toEqual(heldNames(css));
		});
	}

	test("a prelude names what the theme holds, and nothing the theme skips", () => {
		const css =
			"@utility Bad.name {\n\tcolor: red;\n}\n@utility tab-* {\n\ttab-size: var(--value);\n}\n@custom Hocus (&:hover);\n@custom pointer (&:hover);\n";
		expect(siteNames(css)).toEqual(["utility tab", "variant pointer"]);
		const theme = themeOf(css, { expecting: ["RI-1035", "RI-1017"] });
		expect(theme.customVariants.map(({ name }) => name)).toEqual(["pointer"]);
	});

	test("a block a scale lifts spans its name as written, the bare key its key", () => {
		const css = "@rounded {\n\t--DEFAULT: 4px;\n\troof-\\* {\n\t\tcolor: red;\n\t}\n}\n";
		expect(sites(css)).toEqual([
			"token @rounded DEFAULT = --DEFAULT",
			"utility @rounded rounded-roof = roof",
		]);
	});
});
