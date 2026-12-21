/**
 * The flat scales, through every layer that reads them.
 *
 * A flat scale — `@shadow`, `@ease`, `@z` and the rest — is one row of
 * FLAT_SCALES, and the resolver, the PostCSS rewriter, enumeration, the token
 * layer and `generate-tokens` all take what they need from that row. Before
 * the registry each of them named the scales again, so a scale added to one
 * list and not another resolved, and then silently never reached `:root`, the
 * completions or the RI-1124 check. Every assertion here is made for every row,
 * so a new row is checked through every layer without a line added here but
 * its sample value.
 */

import { describe, expect, it } from "vitest";
import { createTokenUsage, recordTokenReferences } from "../../src/theme/tokens/token-refs.js";
import { FLAT_SCALES, type FlatScaleDirective } from "../../src/theme/scales.js";
import { listThemeTokens } from "../../src/editor/tokens.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { enumerateClassNames, UTILITY_VALUE_SPACES } from "../../src/utilities/enumerate.js";
import { themeValue } from "../helpers/engine/functions.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { SCALE_VALUES } from "../helpers/fixtures/directive-samples.js";
import { readTheme, shippedDefaults, themeOf } from "../helpers/engine/theme.js";
import { added, ownEntries, sampleSheet } from "./kit.js";

const ROWS = (Object.keys(FLAT_SCALES) as FlatScaleDirective[]).map((directive) => ({
	directive,
	...FLAT_SCALES[directive],
	sample: SCALE_VALUES[directive],
}));

describe.each(ROWS)("@$directive", ({ directive, field, usage: used, sample }) => {
	const css = sampleSheet(directive, "probe");
	// Read in each case rather than while the suite is collected, so a read that
	// throws fails its row, not the file.
	const read = () => readTheme(css);

	it("merges its entries into its theme record", () => {
		const { theme, codes } = read();
		expect(codes).toEqual([]);
		expect(ownEntries(theme, field)).toEqual({ probe: sample });
	});

	it("is listed in the editor's theme tokens", () => {
		const listed = (theme: ResolvedTheme) => listThemeTokens(theme)[field];
		expect(added(listed(read().theme), listed(shippedDefaults()))).toEqual({ probe: sample });
	});

	it("is a token family whose variables `:root` writes when read", async () => {
		const usage = createTokenUsage();
		recordTokenReferences(`var(--${directive}-probe)`, usage);
		expect([...usage[used]], `no token family reads "--${directive}-"`).toEqual(["probe"]);
		const compiled = await compileStylesheet(
			`${css}\n.reader { --read: var(--${directive}-probe); }`,
		);
		expect(compiled.css).toContain(`--${directive}-probe: ${sample};`);
	});

	it("is a variable `--theme()` knows, holding the entry as written", () => {
		const { theme } = read();
		expect(themeValue(`--${directive}-probe`, theme)).toBe(`var(--${directive}-probe)`);
		expect(themeValue(`--${directive}-probe`, theme, true)).toBe(sample);
	});
});

// `@breakpoint` names variants, so it has no class family.
const FAMILY_ROWS = ROWS.flatMap(({ family, ...row }) =>
	family === null ? [] : [{ ...row, family }],
);

describe.each(FAMILY_ROWS)(
	"@$directive in the $family- family",
	({ directive, family, field, sample }) => {
		it("offers its names as classes", () => {
			expect(UTILITY_VALUE_SPACES.get(family)?.kinds).toContain(directive);
			const names = enumerateClassNames(themeOf(sampleSheet(directive, "probe"))).classes.map(
				(c) => c.name,
			);
			expect(names).toContain(`${family}-probe`);
		});

		it("takes utility blocks", () => {
			const blocks = themeOf(`@${directive} { probe-block { color: red; } }`);
			expect(blocks.customUtilities.map((u) => u.name)).toEqual([`${family}-probe-block`]);
		});

		it("cuts a block whose name it refuses out of the body, so its declarations are no entries", () => {
			// Left in place, the brace-blind entry reader read `color: red` as a token.
			const { theme, codes } = readTheme(
				`@${directive} { probe: ${sample};\n\tbad.name-* { color: red; }\n\tother: ${sample}; }`,
			);
			expect(codes).toEqual(["RI-1035"]);
			expect(ownEntries(theme, field)).toEqual({ probe: sample, other: sample });
		});
	},
);
