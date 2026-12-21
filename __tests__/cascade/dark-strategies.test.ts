/**
 * The dark strategies (`@color dark { variant: … }`, cascade/variants/fixed.ts
 * `appearanceVariant`), read off whole builds, because the preflight that
 * flips the tokens has to agree with the rule `dark:` writes, and a strategy
 * the theme refuses is reported by the build. Each rule is read as what it says
 * — its selector and the at-rules around it — not as printed text.
 */

import { describe, expect, it } from "vitest";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { readRules } from "../helpers/engine/compiled-css.js";
import { BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";

/** The rules of `css` for `cls`, in order, each as its selector and the at-rules around it. */
const rulesFor = (css: string, cls: string) =>
	readRules(css)
		.filter(({ selector }) => hasRuleFor(selector, cls))
		.map(({ selector, wrappers }) => ({ selector, wrappers }));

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
		// The preflight always sets color-scheme from `data-appearance`; what the
		// default strategy must not do is put it in the utility rules.
		const out = await compile("", ["dark:flex", "light:flex"]);
		expect(rulesFor(out, "dark:flex")).toEqual([
			{ selector: ".dark\\:flex", wrappers: ["@media (prefers-color-scheme: dark)"] },
		]);
		expect(rulesFor(out, "light:flex")).toEqual([
			{ selector: ".light\\:flex", wrappers: ["@media (prefers-color-scheme: light)"] },
		]);
	});

	it("appearance emits both the explicit attribute and the unoverridden OS preference", async () => {
		// Two rules, because no single one can say "attribute set, OR preference
		// with no attribute". Dropping either silently halves the strategy: the
		// first alone ignores the OS, the second alone ignores the toggle.
		const out = await compile("@color dark { variant: appearance; }", ["dark:flex"]);
		expect(rulesFor(out, "dark:flex")).toEqual([
			{ selector: ':where(html[data-appearance="dark"]) .dark\\:flex', wrappers: [] },
			{
				selector: ':where(html:not([data-appearance="light"])) .dark\\:flex',
				wrappers: ["@media (prefers-color-scheme: dark)"],
			},
		]);
	});

	it("appearance mirrors itself for light:", async () => {
		const out = await compile("@color dark { variant: appearance; }", ["light:flex"]);
		expect(rulesFor(out, "light:flex")).toEqual([
			{ selector: ':where(html[data-appearance="light"]) .light\\:flex', wrappers: [] },
			{
				selector: ':where(html:not([data-appearance="dark"])) .light\\:flex',
				wrappers: ["@media (prefers-color-scheme: light)"],
			},
		]);
	});

	it("appearance agrees with the preflight that flips the tokens", async () => {
		// One switch drives both halves: the preflight sets color-scheme from the
		// same attribute the variant reads.
		const out = await compile("@color dark { variant: appearance; }", ["dark:flex"]);
		const preflight = readRules(out).filter(
			({ selector }) => selector === 'html[data-appearance="dark"]',
		);
		expect(preflight.map(({ own }) => own["color-scheme"])).toEqual(["dark"]);
		expect(rulesFor(out, "dark:flex").map(({ selector }) => selector)).toContain(
			':where(html[data-appearance="dark"]) .dark\\:flex',
		);
	});

	it("selector emits one rule, at zero specificity, and ignores the OS preference", async () => {
		// `:where()` is the reason `dark:bg-white` loses to a later `bg-black`
		// exactly as the media-query form does.
		const out = await compile("@color dark { variant: selector(.dark); }", ["dark:flex"]);
		expect(rulesFor(out, "dark:flex")).toEqual([
			{ selector: ":where(.dark, .dark *) .dark\\:flex", wrappers: [] },
		]);
		expect(out).not.toContain("prefers-color-scheme");
	});

	it("selector makes light: the negation, so the two never both match", async () => {
		const out = await compile("@color dark { variant: selector(.dark); }", ["light:flex"]);
		expect(rulesFor(out, "light:flex")).toEqual([
			{ selector: ":where(:not(.dark, .dark *)) .light\\:flex", wrappers: [] },
		]);
	});

	it("stacks with other variants, wrapping every branch", async () => {
		const out = await compile("@breakpoint { sm: 40rem; }\n@color dark { variant: appearance; }", [
			"sm:dark:hover:flex",
		]);
		const branches = rulesFor(out, "sm:dark:hover:flex");
		expect(branches).toHaveLength(2);
		for (const { selector, wrappers } of branches) {
			expect(wrappers[0]).toBe("@media (min-width: 40rem)");
			expect(selector).toMatch(/:hover$/);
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
		expect(rulesFor(out, "dark:flex").map((rule) => rule.selector)).toEqual([
			`:where(${selector}, ${selector} *) .dark\\:flex`,
		]);
	});

	it.each(["nonsense", "selector()", 'selector("")', "selector(' ')"])(
		"refuses %s with RI-1111 and keeps the OS preference, rather than disabling dark:",
		async (variant) => {
			const { css, codes } = await build(`@color dark { variant: ${variant}; }`, ["dark:flex"]);
			expect(codes).toEqual(["RI-1111"]);
			expect(rulesFor(css, "dark:flex")).toEqual([
				{ selector: ".dark\\:flex", wrappers: ["@media (prefers-color-scheme: dark)"] },
			]);
		},
	);
});
