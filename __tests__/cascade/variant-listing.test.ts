/**
 * The variant listing says what resolution writes.
 *
 * `listVariants` (cascade/variants.ts) is what an editor shows for a variant:
 * a completion's detail, a hover. The theme decides what a variant writes, as the
 * dark strategy and a block-form `@custom` do, so this holds the listing to
 * resolution, theme by theme.
 *
 * A listed variant agrees when it resolves and its `wraps` is a field of the
 * wrapper resolution writes: its at-rule, its state or its selector.
 */

import { describe, expect, it } from "vitest";
import { listVariants, resolveVariant } from "../../src/cascade/variants.js";
import { atRuleOf, stateOf, wrapperSelector } from "../helpers/cascade.js";
import { holdRule } from "../helpers/policy.js";
import { themeOf } from "../helpers/theme.js";

/** Themes whose decisions reach what a variant writes, each the CSS that makes it. */
const THEMES: Readonly<Record<string, string>> = {
	"the default theme": "@breakpoint { md: 48rem; }\n",
	"a selector dark strategy": "@color dark {\n\tvariant: selector(.dark);\n}\n",
	"the appearance dark strategy": "@color dark {\n\tvariant: appearance;\n}\n",
	"custom variants": [
		"@custom hocus (&:hover, &:focus);",
		"@custom coarse { @media (pointer: coarse) { @slot; } }",
		"",
	].join("\n"),
};

describe("the variant listing", () => {
	it("says what resolution writes, theme by theme", () => {
		const parted = Object.entries(THEMES).flatMap(([name, css]) => {
			const theme = themeOf(css);
			return listVariants(theme)
				.filter(({ kind }) => kind !== "pattern")
				.flatMap((listed) => {
					const wrapper = resolveVariant(listed.name, theme);
					const fields = [
						atRuleOf(wrapper),
						stateOf(wrapper),
						wrapperSelector(wrapper),
						wrapper?.kind === "starting-style" ? "@starting-style" : undefined,
					];
					if (wrapper !== null && fields.includes(listed.wraps)) return [];
					return [
						{
							where: `${name}: ${listed.name}`,
							text: `listed "${listed.wraps}", resolves to ${wrapper === null ? "nothing" : JSON.stringify(wrapper)}`,
						},
					];
				});
		});
		holdRule(parted, {}, "describe the variant by what resolution writes for it");
	});

	it("lists something from each theme, so a listing that stops answering cannot pass", () => {
		for (const css of Object.values(THEMES)) {
			expect(
				listVariants(themeOf(css)).filter(({ kind }) => kind !== "pattern").length,
			).toBeGreaterThan(50);
		}
		expect(listVariants(themeOf(THEMES["custom variants"])).map(({ name }) => name)).toEqual(
			expect.arrayContaining(["hocus", "coarse"]),
		);
	});
});
