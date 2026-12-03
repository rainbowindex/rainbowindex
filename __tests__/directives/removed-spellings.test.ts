/**
 * The directive spellings that are gone.
 *
 * Three read as CSS and no longer mean what they did (directives/removed.ts). For
 * those the claim is the pair that makes a removal safe: the old form is *inert*,
 * and it *says so*, once, with the code and the replacement spelling. Every other
 * dropped spelling fails as what the grammar says of it: PostCSS refuses the ones
 * it cannot parse, and a reader that never runs PostCSS reports the rest.
 */

import postcss from "postcss";
import { describe, expect, test } from "vitest";
import { withCode } from "../helpers/diagnostics.js";
import { REMOVED_ROWS, REMOVED_SAMPLES, type RemovedRow } from "../helpers/removed-spellings.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { readTheme } from "../helpers/theme.js";

/** What a compile defines: the generated sections, the classes it compiled and the theme. */
async function defined(css: string, classes: readonly string[]) {
	const { sections, classNames, theme } = await compileStylesheet(css, classes);
	return { sections, classNames, theme };
}

const ROWS = REMOVED_ROWS.map((row) => ({ row, ...(REMOVED_SAMPLES[row] as RemovedRow) }));

describe.each(ROWS)("$row", ({ code, samples, lookalikes }) => {
	describe.each(samples)("in $label", ({ legacy, inert, canonical, hint, classes }) => {
		test("the removed spelling is inert: it compiles as the stylesheet without it", async () => {
			expect(await defined(legacy, classes)).toEqual(await defined(inert, classes));
		});

		test("the removed spelling says so once, naming its replacement", async () => {
			const compiled = await compileStylesheet(legacy, classes);
			expect(compiled.codes).toEqual([code]);
			expect(withCode(compiled, code)).toEqual([expect.stringContaining(hint)]);
		});

		test("the canonical spelling is silent, and takes effect", async () => {
			const compiled = await compileStylesheet(canonical, classes);
			expect(compiled.warnings).toEqual([]);
			if (canonical !== inert) {
				expect(await defined(canonical, classes)).not.toEqual(await defined(inert, classes));
			}
		});
	});

	test.each(lookalikes)("is not %j", async (css, codes) => {
		expect((await compileStylesheet(css)).codes).toEqual(codes);
		expect(codes).not.toContain(code);
	});
});

describe("a spelling with no row", () => {
	test.each([
		["a removal with a `;`", "@color { !slate; }", "RI-1035"],
		["a removal with none, a legal end of a block", "@color { !slate }", "RI-1035"],
		["a removal in a scale", "@shadow { !card; }", "RI-1035"],
		["a removal in @utility's group", "@utility { !card; }", "RI-1035"],
		["a @fluid keyword", "@fluid { min: 20rem; max: 80rem; parabolic; }", "RI-1054"],
		["a @color flag", "@color { punchy { ramp: 0.18 330; parabolic; } }", "RI-1127"],
		["the pre-pass's old flag", "@color { p { ramp: 0.18 330; --ri-inline: true; } }", "RI-1127"],
		["a block after a colour", "@color { punchy: 0.18 330 { dark: fixed; } }", "RI-1053"],
		["a block after an animation", "@animate { spin: 1s { to { top: 0; } } }", "RI-1053"],
		["a block after a slot", '@font { sans: "Inter" { weight: 400; } }', "RI-1053"],
		["a bare face path", '@font { display { family: "S"; face: /fonts/S.woff2; } }', "RI-1217"],
		[
			"a block after a face",
			'@font { display { family: "S"; face: url("/f.woff2") { style: italic; } } }',
			"RI-1217",
		],
		["a bare star in a block's name", "@rounded { roof-* { top: 0; } }", "RI-1035"],
		["a bare star in @utility's group", "@utility { tab-* { top: 0; } }", "RI-1035"],
	])("%s is reported as what it is: %s", (_label, css, code) => {
		expect(readTheme(css).codes).toEqual([code]);
	});

	test.each([
		"@color { !slate; }",
		"@color { !slate }",
		"@fluid { parabolic; }",
		"@color { p { ramp: 0.18 330; inline; } }",
	])("is a parse error to PostCSS, with no pre-pass to hide it: %s", (css) => {
		expect(() => postcss.parse(css)).toThrow(/Unknown word/);
	});

	test("the `@font-<slot>` at-rule is a standard at-rule, and no directive", () => {
		const { directives, codes } = readTheme('@font-sans "Inter" from google;\n');
		expect(directives).toEqual([]);
		expect(codes).toEqual([]);
	});

	test("a hand-written `--ri-` declaration is the declaration it is", () => {
		const { theme, codes } = readTheme("@shadow { --ri-rm: 0 1px red; }");
		expect(codes).toEqual([]);
		expect(theme.shadows["--ri-rm"]).toBe("0 1px red");
	});
});
