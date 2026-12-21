/**
 * The typography family (utilities/typography.ts): size, weight, family,
 * leading, tracking, decoration and the text properties beside them; the
 * `/line-height` modifier; and numeric weights against the loaded fonts. The
 * fluid sizes, `text-fluid-*`, are fluid.test.ts's. Each row is a class and every declaration it sets, read the way the
 * compiler reads it, against the fixture type scale.
 */

import { describe, expect, test } from "vitest";
import { resolveUtility } from "../../src/utilities/index.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { TYPOGRAPHY } from "../../src/utilities/typography.js";
import { DISCARD } from "../../src/report.js";
import { consoleFromHere } from "../helpers/kit/console.js";
import { spacing } from "../helpers/fixtures/emitted.js";
import { systemSlot } from "../helpers/engine/fonts.js";
import { riFor } from "../helpers/engine/merge.js";
import { declsOf, resolveClass } from "../helpers/engine/resolve.js";
import { emits, everyStatic } from "../helpers/engine/emits.js";
import { readTheme, themeOf, withFixtures } from "../helpers/engine/theme.js";
import { STATIC_MONO, VARIABLE_SANS, withFonts } from "./weight-fonts.js";

const theme = withFixtures(["scales", "typography"]);

/** `ri()` bound to the suite's theme, whose weights and families its merges name. */
const ri = riFor(theme);

describe("every static the family's table lists", () => {
	everyStatic(TYPOGRAPHY.statics ?? {}, theme);
});

describe("size, weight and family", () => {
	emits(
		[
			["text-lg", { "font-size": "var(--text-lg)", "line-height": "var(--text-lg-leading)" }],
			["text-[clamp(1rem,2vw,2rem)]", { "font-size": "clamp(1rem, 2vw, 2rem)" }],
			["text-[1.5rem]", { "font-size": "1.5rem" }],
			["font-bold", { "font-weight": "700" }],
			["font-sans", { "font-family": "var(--font-sans)" }],
			["font-mono", { "font-family": "var(--font-mono)" }],
			["italic", { "font-style": "italic" }],
			["not-italic", { "font-style": "normal" }],
		],
		theme,
	);

	// A bracket on `font-` is a weight when it is a number and a family when it
	// is a list of names, with `_` decoding to a space (a class name has none)
	// and a `family-name` hint forcing the family.
	emits(
		[
			["font-[550]", { "font-weight": "550" }],
			["font-[650]", { "font-weight": "650" }],
			['font-["IBM Plex Sans",sans-serif]', { "font-family": '"IBM Plex Sans",sans-serif' }],
			['font-["IBM_Plex_Sans",sans-serif]', { "font-family": '"IBM Plex Sans",sans-serif' }],
			["font-[Georgia,_serif]", { "font-family": "Georgia, serif" }],
			["font-[family-name:Georgia,_serif]", { "font-family": "Georgia, serif" }],
			["font-(family-name:--brand)", { "font-family": "var(--brand)" }],
		],
		theme,
	);

	// Unhinted, the rest is read as Tailwind 4.3.3 reads it (each row measured
	// against `bench/node_modules/tailwindcss`): a list of names — none starting
	// with a digit, one at least not a `var()` — is the family, a word or a
	// colour-looking one included; a number, a math call, a value opening with
	// `var(` and anything else is the weight. Any hint but `family-name` is the
	// weight.
	emits(
		[
			["font-[#f00]", { "font-family": "#f00" }],
			["font-[Inter]", { "font-family": "Inter" }],
			["font-[bold]", { "font-family": "bold" }],
			["font-[ui-sans-serif]", { "font-family": "ui-sans-serif" }],
			["font-[rgb(0_0_0)]", { "font-family": "rgb(0 0 0)" }],
			["font-['Inter']", { "font-family": "'Inter'" }],
			["font-[Inter,var(--x)]", { "font-family": "Inter,var(--x)" }],
			["font-[1px]", { "font-weight": "1px" }],
			["font-[.5]", { "font-weight": ".5" }],
			["font-[1a,b]", { "font-weight": "1a,b" }],
			["font-[a,1b]", { "font-weight": "a,1b" }],
			["font-[min(400,500)]", { "font-weight": "min(400, 500)" }],
			["font-[var(--x)]", { "font-weight": "var(--x)" }],
			["font-[var(--a),serif]", { "font-weight": "var(--a),serif" }],
			["font-(--x)", { "font-weight": "var(--x)" }],
			["font-(--x,serif)", { "font-weight": "var(--x,serif)" }],
			["font-[length:1px]", { "font-weight": "1px" }],
			["font-[number:600]", { "font-weight": "600" }],
		],
		theme,
	);

	test("ri() claims the property the engine emits for the same value", () => {
		expect(ri("font-bold font-[Inter]")).toBe("font-bold font-[Inter]");
		expect(ri("font-sans font-[Inter]")).toBe("font-[Inter]");
		expect(ri("font-bold font-(--x,serif)")).toBe("font-(--x,serif)");
		expect(ri("font-sans font-(--x,serif)")).toBe("font-sans font-(--x,serif)");
	});

	// A bracket on `text-` is the size unless it reads as a colour, as
	// `light-dark()` does on `text-` and `decoration-` alike.
	emits(
		[
			["text-[light-dark(white,black)]", { color: "light-dark(white,black)" }],
			[
				"decoration-[light-dark(white,black)]",
				{ "text-decoration-color": "light-dark(white,black)" },
			],
		],
		theme,
	);
});

describe("leading, tracking and indent", () => {
	emits(
		[
			["leading-tight", { "line-height": "1.25" }],
			["leading-7", { "line-height": "1.75rem" }],
			["leading-px", { "line-height": "1px" }],
			["leading-[1.2]", { "line-height": "1.2" }],
			["tracking-wide", { "letter-spacing": "0.025em" }],
			["tracking-[0.02em]", { "letter-spacing": "0.02em" }],
			["indent-4", { "text-indent": spacing("4") }],
			["indent-px", { "text-indent": "1px" }],
			["indent-[2ch]", { "text-indent": "2ch" }],
		],
		theme,
	);
});

describe("decoration", () => {
	emits(
		[
			["underline", { "text-decoration-line": "underline" }],
			["overline", { "text-decoration-line": "overline" }],
			["line-through", { "text-decoration-line": "line-through" }],
			["no-underline", { "text-decoration-line": "none" }],
			["decoration-solid", { "text-decoration-style": "solid" }],
			["decoration-wavy", { "text-decoration-style": "wavy" }],
			["decoration-2", { "text-decoration-thickness": "2px" }],
			["decoration-auto", { "text-decoration-thickness": "auto" }],
			["decoration-from-font", { "text-decoration-thickness": "from-font" }],
			["decoration-[0.15em]", { "text-decoration-thickness": "0.15em" }],
			// An unhinted custom property is the colour; a length hint the thickness.
			["decoration-[#ff0000]", { "text-decoration-color": "#ff0000" }],
			["decoration-(--c)", { "text-decoration-color": "var(--c)" }],
			["decoration-(length:--t)", { "text-decoration-thickness": "var(--t)" }],
			["decoration-[length:var(--t)]", { "text-decoration-thickness": "var(--t)" }],
			["underline-offset-2", { "text-underline-offset": "2px" }],
			["underline-offset-4", { "text-underline-offset": "4px" }],
			["underline-offset-auto", { "text-underline-offset": "auto" }],
			["underline-offset-[3px]", { "text-underline-offset": "3px" }],
			["-underline-offset-2", { "text-underline-offset": "calc(2px * -1)" }],
		],
		theme,
	);
});

describe("text properties", () => {
	emits(
		[
			["uppercase", { "text-transform": "uppercase" }],
			["lowercase", { "text-transform": "lowercase" }],
			["capitalize", { "text-transform": "capitalize" }],
			["normal-case", { "text-transform": "none" }],
			["text-left", { "text-align": "left" }],
			["text-center", { "text-align": "center" }],
			["text-balance", { "text-wrap": "balance" }],
			["text-pretty", { "text-wrap": "pretty" }],
			["text-wrap", { "text-wrap": "wrap" }],
			["text-nowrap", { "text-wrap": "nowrap" }],
			["text-clip", { "text-overflow": "clip" }],
			["text-ellipsis", { "text-overflow": "ellipsis" }],
			["truncate", { overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }],
			["whitespace-break-spaces", { "white-space": "break-spaces" }],
			["hyphens-none", { hyphens: "none" }],
			["hyphens-manual", { hyphens: "manual" }],
			["hyphens-auto", { hyphens: "auto" }],
			["break-words", { "overflow-wrap": "break-word" }],
			["break-all", { "word-break": "break-all" }],
			["wrap-normal", { "overflow-wrap": "normal" }],
			["wrap-break-word", { "overflow-wrap": "break-word" }],
			["wrap-anywhere", { "overflow-wrap": "anywhere" }],
			["align-super", { "vertical-align": "super" }],
			["align-[12px]", { "vertical-align": "12px" }],
			["align-(--v)", { "vertical-align": "var(--v)" }],
			["align-[var(--v)]", { "vertical-align": "var(--v)" }],
			["tab-4", { "tab-size": "4" }],
			["tab-[8]", { "tab-size": "8" }],
			["tab-[var(--t)]", { "tab-size": "var(--t)" }],
			["content-none", { content: "none" }],
			["content-['hello']", { content: "'hello'" }],
			["list-decimal", { "list-style-type": "decimal" }],
			["list-inside", { "list-style-position": "inside" }],
			["list-[upper-roman]", { "list-style-type": "upper-roman" }],
			["list-(--t)", { "list-style-type": "var(--t)" }],
			["list-[var(--t)]", { "list-style-type": "var(--t)" }],
			["list-image-none", { "list-style-image": "none" }],
			["list-image-[url(bullet.svg)]", { "list-style-image": "url(bullet.svg)" }],
			["font-stretch-normal", { "font-stretch": "normal" }],
			["font-stretch-condensed", { "font-stretch": "condensed" }],
			["font-stretch-extra-condensed", { "font-stretch": "extra-condensed" }],
			["font-stretch-semi-expanded", { "font-stretch": "semi-expanded" }],
			["font-stretch-ultra-expanded", { "font-stretch": "ultra-expanded" }],
			["font-stretch-50", { "font-stretch": "50%" }],
			["font-stretch-[80%]", { "font-stretch": "80%" }],
			['font-features-["cv11"_1]', { "font-feature-settings": '"cv11" 1' }],
			["font-features-(--f)", { "font-feature-settings": "var(--f)" }],
			["font-features-[var(--f)]", { "font-feature-settings": "var(--f)" }],
			[
				"line-clamp-3",
				{
					overflow: "hidden",
					display: "-webkit-box",
					"-webkit-box-orient": "vertical",
					"-webkit-line-clamp": "3",
				},
			],
			[
				"line-clamp-none",
				{
					overflow: "visible",
					display: "block",
					"-webkit-box-orient": "horizontal",
					"-webkit-line-clamp": "unset",
				},
			],
		],
		theme,
	);

	test("break-normal resets overflow-wrap and word-break, and ri() reads it as covering both", () => {
		// It undoes `break-words` and the preflight's inherited `overflow-wrap:
		// break-word`, so it resets both properties, as Tailwind's does.
		expect(declsOf("break-normal", theme)).toEqual({
			"overflow-wrap": "normal",
			"word-break": "normal",
		});
		expect(ri("break-words break-normal")).toBe("break-normal");
		expect(ri("wrap-break-word break-normal")).toBe("break-normal");
		// break-all sets word-break alone, so the overflow-wrap reset survives it.
		expect(ri("break-normal break-all")).toBe("break-normal break-all");
	});
});

/**
 * `font-variant-numeric` is composed from one slot per axis, so `ordinal` and
 * `tabular-nums` on one element both apply: each class writes its slot, then
 * the whole property reading every slot. `normal-nums` resets the property.
 */
describe("numeric variants", () => {
	const COMPOSED =
		"var(--ri-ordinal,) var(--ri-slashed-zero,) var(--ri-numeric-figure,) var(--ri-numeric-spacing,) var(--ri-numeric-fraction,)";

	const slots: readonly (readonly [cls: string, slot: string])[] = [
		["tabular-nums", "--ri-numeric-spacing"],
		["ordinal", "--ri-ordinal"],
		["slashed-zero", "--ri-slashed-zero"],
		["lining-nums", "--ri-numeric-figure"],
		["diagonal-fractions", "--ri-numeric-fraction"],
	];
	emits(
		[
			...slots.map(
				([cls, slot]) => [cls, { [slot]: cls, "font-variant-numeric": COMPOSED }] as const,
			),
			["normal-nums", { "font-variant-numeric": "normal" }],
		],
		theme,
	);
});

/**
 * `text-<size>/<modifier>` sets the size and overrides its leading. A modifier
 * reads the way `leading-*` does — the theme's leading scale, then a spacing
 * multiple — or as written in a bracket or a custom property. A stated
 * modifier that resolves to nothing takes the class with it, rather than
 * falling back to the size's own leading: a modifier carrying an injection
 * would otherwise leave a half-honoured `text-lg`.
 */
describe("the line-height modifier", () => {
	test("reads a numeric modifier as leading-* reads it", () => {
		expect(declsOf("text-lg/7", theme)).toEqual({
			"font-size": "var(--text-lg)",
			"line-height": declsOf("leading-7", theme)?.["line-height"],
		});
	});

	emits(
		[
			["text-lg/7", { "font-size": "var(--text-lg)", "line-height": "1.75rem" }],
			["text-lg/[1.5]", { "font-size": "var(--text-lg)", "line-height": "1.5" }],
			["text-lg/(--lh)", { "font-size": "var(--text-lg)", "line-height": "var(--lh)" }],
			["text-lg/[1.5;color:red]", null],
		],
		theme,
	);

	// A bare number in a line-height position is a spacing multiple, as it is
	// everywhere else on the scale, in both spellings — `px` excepted, which is
	// a length nobody means as a line height.
	describe("against a theme with no leading scale", () => {
		const sm = themeOf("@text { sm: 0.875rem, 1.25rem; }");

		emits(
			[
				["leading-6", { "line-height": spacing("6") }],
				["text-sm/6", { "font-size": "var(--text-sm)", "line-height": spacing("6") }],
				["text-[20px]/7", { "font-size": "20px", "line-height": spacing("7") }],
				["leading-px", { "line-height": "1px" }],
				["text-sm/px", null],
				["text-sm/zzz", null],
				["text-[20px]/zzz", null],
				["text-sm", { "font-size": "var(--text-sm)", "line-height": "var(--text-sm-leading)" }],
			],
			sm,
		);

		test("a theme entry wins over the multiple", () => {
			// The entry shadows the built-in `leading-7`, which RI-1124 says.
			const themed = readTheme("@text { sm: 0.875rem, 1.25rem; }\n@leading { 7: 99rem; }");
			expect(themed.codes).toEqual(["RI-1124"]);
			expect(declsOf("text-sm/7", themed.theme)).toEqual({
				"font-size": "var(--text-sm)",
				"line-height": "99rem",
			});
		});
	});
});

/**
 * `font-<number>` is a weight from 1 to 1000, and a named `@weight` entry wins
 * over the number it spells. Against the loaded fonts the weight is checked as
 * a union: RI-1504 when no loaded font provides it — a system slot provides
 * every weight — and nothing when no font is loaded at all.
 */
describe("numeric font weights", () => {
	emits(
		[
			["font-500", { "font-weight": "500" }],
			["font-0", null],
			["font-1001", null],
			["font-9000", null],
		],
		theme,
	);

	test("a named @weight entry wins over the numeric form", () => {
		const named = readTheme("@weight { 500: 550; }");
		expect(named.codes).toEqual(["RI-1124"]);
		expect(declsOf("font-500", withFixtures(["scales", "typography"], named.theme))).toEqual({
			"font-weight": "550",
		});
	});

	test.each([
		["font-300", [VARIABLE_SANS]],
		["font-450", [VARIABLE_SANS]],
		["font-617", [VARIABLE_SANS]],
		["font-900", [VARIABLE_SANS]],
		["font-400", [STATIC_MONO]],
		["font-700", [STATIC_MONO]],
		// One covering slot is enough.
		["font-550", [VARIABLE_SANS, STATIC_MONO]],
		["font-550", [systemSlot()]],
		["font-550", []],
	] as const)("%s is quiet with the fonts loaded", (cls, fonts) => {
		const resolved = resolveClass(cls, withFonts(theme, ...fonts));
		expect(resolved.decls).toEqual({ "font-weight": cls.slice("font-".length) });
		expect(resolved.warnings).toEqual([]);
	});

	test.each([
		["font-200", [VARIABLE_SANS], "Inter 300 to 900"],
		["font-950", [VARIABLE_SANS], "Inter 300 to 900"],
		["font-550", [STATIC_MONO], "Fira Code 400, 700"],
	] as const)("%s still compiles, and RI-1504 names what is loaded", (cls, fonts, loaded) => {
		const resolved = resolveClass(cls, withFonts(theme, ...fonts));
		expect(resolved.decls).toEqual({ "font-weight": cls.slice("font-".length) });
		expect(resolved.codes).toEqual(["RI-1504"]);
		expect(resolved.warnings[0]).toContain(loaded);
	});

	test("a caller that passes DISCARD hears nothing, and nothing is printed", () => {
		const printed = consoleFromHere();
		const result = resolveUtility(
			parseUtility("font-200"),
			withFonts(theme, VARIABLE_SANS),
			DISCARD,
		);
		expect(result?.declarations).toEqual([{ property: "font-weight", value: "200" }]);
		expect(printed.warns).toEqual([]);
	});
});
