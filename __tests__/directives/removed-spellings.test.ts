/**
 * The directive spellings that are gone.
 *
 * Three read as CSS and no longer mean what they did (directives/removed.ts). For
 * those the claim is the pair that makes a removal safe: the old form is *inert*,
 * and it *says so*, once, with the code and the replacement spelling. Every other
 * dropped spelling fails as what the grammar says of it: PostCSS refuses the ones
 * it cannot parse, and a reader that never runs PostCSS reports the rest.
 */

import { describe, expect, test } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { readTheme } from "../helpers/engine/theme.js";
import { DROPPED, REMOVED_ROWS, REMOVED_SAMPLES, type RemovedRow } from "./removed-spellings.js";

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
	test.each(DROPPED)("$label is reported as what it is: $codes", async ({ legacy, codes }) => {
		expect((await compileStylesheet(legacy)).codes).toEqual(codes);
	});

	const replaced = DROPPED.flatMap(({ label, canonical }) =>
		canonical === null ? [] : [{ label, canonical }],
	);
	test.each(replaced)(
		"$label has a canonical spelling that compiles clean",
		async ({ canonical }) => {
			expect((await compileStylesheet(canonical)).warnings).toEqual([]);
		},
	);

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
