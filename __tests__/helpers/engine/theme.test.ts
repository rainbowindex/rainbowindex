import { describe, expect, it } from "vitest";
import { resolveDirectives } from "../../../src/directives/resolver.js";
import { messagesOf } from "../kit/diagnostics.js";
import { FIXTURE_COLORS } from "../fixtures/fixture-colors.js";
import { FIXTURE_LAYERS } from "../fixtures/fixture-layers.js";
import { asTheme, readTheme, shippedDefaults, themeOf, withFixtures } from "./theme.js";

describe("themeOf", () => {
	it("reads the theme a stylesheet declares", () => {
		expect(themeOf("@breakpoint { tablet: 50rem; }").breakpoints).toEqual({ tablet: "50rem" });
	});

	it("throws on a stylesheet that warns, naming the warning", () => {
		expect(() => themeOf("@color { brand: nope; }")).toThrow(/readTheme\(\)[\s\S]*\[RI-/);
	});

	it("lets a fixture raise the codes it expects, and no other", () => {
		const shadows = "@utility flex-* { gap: var(--value); }";
		expect(readTheme(shadows).codes).toEqual(["RI-1032"]);
		expect(() => themeOf(shadows)).toThrow(/readTheme\(\)/);
		expect(themeOf(shadows, { expecting: ["RI-1032"] }).customUtilities).toHaveLength(1);
		expect(() =>
			themeOf(`${shadows}\n@color { brand: nope; }`, { expecting: ["RI-1032"] }),
		).toThrow(/^themeOf\(\) warned[^\n]*\n\[RI-1\d{3}\][^\n]*$/);
	});
});

describe("readTheme", () => {
	it("returns the theme with every warning and its code", () => {
		const read = readTheme("@color { brand: nope; }\n@breakpoint { tablet: 50rem; }");
		expect(read.theme.breakpoints).toEqual({ tablet: "50rem" });
		expect(messagesOf(read).length).toBeGreaterThan(0);
		expect(read.codes).toEqual(messagesOf(read).map((w) => w.slice(1, 8)));
	});
});

describe("shippedDefaults", () => {
	it("is the theme of a stylesheet with no directives, one object however often asked", () => {
		expect(shippedDefaults()).toBe(shippedDefaults());
		expect(shippedDefaults()).toEqual(resolveDirectives([]));
	});
});

describe("asTheme", () => {
	it("is the default theme for no CSS, the theme CSS declares, or the theme given", () => {
		expect(asTheme("")).toBe(shippedDefaults());
		expect(asTheme()).toBe(shippedDefaults());
		expect(asTheme("@breakpoint { tablet: 50rem; }").breakpoints).toEqual({ tablet: "50rem" });
		const theme = themeOf("@ease { in: linear; }");
		expect(asTheme(theme)).toBe(theme);
	});

	it("throws on CSS that warns, as themeOf does", () => {
		expect(() => asTheme("@color { brand: nope; }")).toThrow(/readTheme\(\)/);
	});
});

describe("withFixtures", () => {
	it("is the same theme whatever order the layers are named in", () => {
		const all = withFixtures(["colors", "scales", "typography"]);
		expect(withFixtures(["typography", "scales", "colors"])).toEqual(all);
		expect(withFixtures(["scales", "colors", "typography"])).toEqual(all);
	});

	it("fills each layer's keys under the base, and keeps what the base defines", () => {
		const base = themeOf(
			"@color { error: 0.2 10; }\n@breakpoint { sm: 1px; }\n@text { md: 9px, 1; }",
		);
		const all = withFixtures(["colors", "scales", "typography"], base);
		expect(all.colors.error).toEqual(base.colors.error);
		expect(all.colors.info).toEqual(FIXTURE_COLORS.info);
		expect(all.breakpoints).toEqual({ ...FIXTURE_LAYERS.scales.breakpoints, sm: "1px" });
		expect(all.text.md).toEqual(base.text.md);
		expect(all.text.lg).toEqual(FIXTURE_LAYERS.typography.text.lg);
	});

	it("layers under the default theme when given no base", () => {
		expect(withFixtures(["colors"])).toEqual({
			...shippedDefaults(),
			colors: { ...FIXTURE_COLORS, ...shippedDefaults().colors },
		});
	});

	it("layers under the base it is given", () => {
		const base = themeOf("@ease { in: linear; }");
		expect(withFixtures(["scales"], base).easing.in).toBe("linear");
		expect(withFixtures(["scales"], base).easing.out).toBe("cubic-bezier(0, 0, 0.2, 1)");
	});
});
