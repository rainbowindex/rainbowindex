/**
 * The variant listing says what resolution writes.
 *
 * `listVariants` (cascade/variants/listing.ts) is what an editor shows for a variant:
 * a completion's detail, a hover. The theme decides what a variant writes, as the
 * dark strategy and a block-form `@custom` do, so this holds the listing to
 * resolution, theme by theme.
 *
 * A listed variant agrees when it resolves and its `wraps` is a field of the
 * wrapper resolution writes: its at-rule, its state or its selector.
 */

import { describe, expect, it } from "vitest";
import { resolveVariant } from "../../src/cascade/variants.js";
import { listVariants } from "../../src/cascade/variants/listing.js";
import { resolveWidthVariant } from "../../src/cascade/width.js";
import { atRuleOf, stateOf, wrapperSelector } from "../helpers/engine/cascade.js";
import { holdRule } from "../helpers/checkout/policy.js";
import { themeOf } from "../helpers/engine/theme.js";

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

	it("names each variant's kind, and what a concrete one wraps", () => {
		const theme = themeOf("@custom hocus { &:hover, &:focus { @slot; } }");
		const byName = new Map(listVariants(theme).map((v) => [v.name, v]));

		expect(byName.get("hover")).toMatchObject({ kind: "pseudo-class", wraps: ":hover" });
		expect(byName.get("before")).toMatchObject({ kind: "pseudo-element", wraps: "::before" });
		expect(byName.get("details-content")).toMatchObject({
			kind: "pseudo-element",
			wraps: "::details-content",
		});
		expect(byName.get("dark")).toMatchObject({ kind: "media" });
		expect(byName.get("hocus")).toMatchObject({ kind: "custom" });
		expect(byName.get("rtl")).toMatchObject({ kind: "special" });
		expect(byName.get("data-")).toMatchObject({ kind: "pattern" });
	});

	it("lists a breakpoint and its container query as they resolve", () => {
		const theme = themeOf("@breakpoint { tablet: 50rem; wide: 100vw; }");
		const listed = new Map(listVariants(theme).map((variant) => [variant.name, variant]));
		for (const name of ["tablet", "@tablet", "wide", "@wide"]) {
			expect(listed.get(name)?.wraps, name).toBe(
				atRuleOf(resolveWidthVariant(name, theme)?.wrapper ?? null),
			);
		}
		expect(listed.get("tablet")).toEqual({
			name: "tablet",
			kind: "breakpoint",
			wraps: "@media (min-width: 50rem)",
		});
		expect(listed.get("@tablet")).toEqual({
			name: "@tablet",
			kind: "container",
			wraps: "@container (min-width: 50rem)",
		});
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
