/**
 * The dark strategies (`@color dark { variant: … }`, cascade/variants/fixed.ts
 * `appearanceVariant`), read off whole builds, because the preflight that
 * flips the tokens has to agree with the rule `dark:` writes.
 */

import { describe, expect, it } from "vitest";
import { BRAND_THEME } from "../helpers/fixture-css.js";
import { compileStylesheet } from "../helpers/stylesheet.js";

/**
 * `dark:` and the color tokens are one theme switch: `@color dark { variant: … }`
 * picks which question both halves ask — the OS preference, the
 * `data-appearance` attribute the preflight reads, or a selector.
 */
describe("@color dark variant strategies", () => {
	/** A whole build of `classNames` under `config`, and what it reported. */
	const build = (config: string, classNames: string[]) =>
		compileStylesheet(`${BRAND_THEME}${config}`, classNames);
	const compile = async (config: string, classNames: string[]): Promise<string> => {
		const { css, codes } = await build(config, classNames);
		expect(codes).toEqual([]);
		return css;
	};

	it("defaults to the OS preference", async () => {
		const out = await compile("", ["dark:flex", "light:flex"]);
		expect(out).toContain("@media (prefers-color-scheme: dark)");
		expect(out).toContain("@media (prefers-color-scheme: light)");
		// The preflight always sets color-scheme from `data-appearance`; what the
		// default strategy must not do is put it in the utility rules.
		const rules = out.split("\n\n").filter((b) => b.includes("\\:flex"));
		expect(rules).toHaveLength(2);
		expect(rules.join("\n")).not.toContain("data-appearance");
	});

	it("appearance emits both the explicit attribute and the unoverridden OS preference", async () => {
		// Two rules, because no single one can say "attribute set, OR preference
		// with no attribute". Dropping either silently halves the strategy: the
		// first alone ignores the OS, the second alone ignores the toggle.
		const out = await compile("@color dark { variant: appearance; }", ["dark:flex"]);
		expect(out).toContain(':where(html[data-appearance="dark"]) .dark\\:flex');
		expect(out).toMatch(
			/@media \(prefers-color-scheme: dark\) \{\n:where\(html:not\(\[data-appearance="light"\]\)\) \.dark\\:flex/,
		);
	});

	it("appearance mirrors itself for light:", async () => {
		const out = await compile("@color dark { variant: appearance; }", ["light:flex"]);
		expect(out).toContain(':where(html[data-appearance="light"]) .light\\:flex');
		expect(out).toContain(':where(html:not([data-appearance="dark"])) .light\\:flex');
	});

	it("appearance agrees with the preflight that flips the tokens", async () => {
		// One switch drives both halves: the preflight sets color-scheme from the
		// same attribute the variant reads.
		const out = await compile("@color dark { variant: appearance; }", ["dark:flex"]);
		expect(out).toContain('html[data-appearance="dark"] {\n  color-scheme: dark;');
		expect(out).toContain(':where(html[data-appearance="dark"]) .dark\\:flex');
	});

	it("selector emits one rule and ignores the OS preference", async () => {
		const out = await compile("@color dark { variant: selector(.dark); }", ["dark:flex"]);
		expect(out).toContain(":where(.dark, .dark *) .dark\\:flex");
		expect(out).not.toContain("prefers-color-scheme");
	});

	it("selector makes light: the negation, so the two never both match", async () => {
		const out = await compile("@color dark { variant: selector(.dark); }", ["light:flex"]);
		expect(out).toContain(":where(:not(.dark, .dark *)) .light\\:flex");
	});

	it("keeps zero specificity, so a later utility still wins", async () => {
		// `:where()` is the reason `dark:bg-white` loses to a later `bg-black`
		// exactly as the media-query form does.
		const out = await compile("@color dark { variant: selector(.dark); }", ["dark:flex"]);
		expect(out).toContain(":where(.dark");
		expect(out).not.toMatch(/(?<!:where\()\.dark \.dark\\:flex/);
	});

	it("stacks with other variants, wrapping every branch", async () => {
		const out = await compile("@breakpoint { sm: 40rem; }\n@color dark { variant: appearance; }", [
			"sm:dark:hover:flex",
		]);
		const branches = out.split("\n\n").filter((b) => b.includes("sm\\:dark\\:hover\\:flex"));
		expect(branches).toHaveLength(2);
		for (const branch of branches) {
			expect(branch).toContain("@media (min-width: 40rem)");
			expect(branch).toContain(":hover");
		}
	});

	it.each([
		['selector(".dark")', ".dark"],
		["selector('.dark')", ".dark"],
		["selector(.dark)", ".dark"],
		['selector("[data-theme=dark]")', "[data-theme=dark]"],
		['selector([data-theme="dark"])', '[data-theme="dark"]'],
		["selector(\"[data-theme='dark']\")", "[data-theme='dark']"],
	])("reads %s as the selector itself", async (variant, selector) => {
		// Quoted is the canonical spelling — Biome cannot parse the bare form —
		// so the quotes belong to the grammar and come off, while a quote inside
		// the selector is the selector's own and stays.
		const out = await compile(`@color dark { variant: ${variant}; }`, ["dark:flex"]);
		expect(out).toContain(`:where(${selector}, ${selector} *) .dark\\:flex`);
	});

	it.each(["nonsense", "selector()", 'selector("")', "selector(' ')"])(
		"refuses %s with RI-1111 and keeps the OS preference, rather than disabling dark:",
		async (variant) => {
			const { css, codes } = await build(`@color dark { variant: ${variant}; }`, ["dark:flex"]);
			expect(codes).toEqual(["RI-1111"]);
			expect(css).toContain("@media (prefers-color-scheme: dark)");
		},
	);
});
