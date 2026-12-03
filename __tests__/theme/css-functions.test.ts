/**
 * The compile-time CSS functions (theme/functions.ts): `--alpha()`, `--spacing()`
 * and `--theme()`, compiled in a value against a theme, each problem reported
 * to the compile's own stream.
 */

import { describe, expect, it } from "vitest";
import { MAX_CSS_FUNCTION_DEPTH } from "../../src/theme/functions.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { withCode } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { compileFunctions, functionValue } from "../helpers/functions.js";
import { rows } from "../helpers/rows.js";
import { themeOf } from "../helpers/theme.js";

/** Three palettes, so a `--theme(--color-red-500)` resolves, and nothing else. */
const THEME = themeOf("@color { red: 0.2 20; blue: 0.2 250; green: 0.2 140; }");

/**
 * One test per name of `inline`: as `--theme(name)` it is `var(name)`, and as
 * `--theme(name inline)` its value, each with nothing reported.
 */
function resolves(theme: ResolvedTheme, inline: Readonly<Record<string, string>>): void {
	rows(inline, (name, value) => {
		expect(functionValue(`--theme(${name})`, theme)).toBe(`var(${name})`);
		expect(functionValue(`--theme(${name} inline)`, theme)).toBe(value);
	});
}

describe("--alpha()", () => {
	it.each([
		["var(--color-red-500) / 0.5", "color-mix(in oklab, var(--color-red-500) 50%, transparent)"],
		["var(--color-blue-300) / 75%", "color-mix(in oklab, var(--color-blue-300) 75%, transparent)"],
		[
			"var(--color-green-400) / 0.8",
			"color-mix(in oklab, var(--color-green-400) 80%, transparent)",
		],
		// An integer over 1 is a percentage.
		["var(--color-red-500) / 50", "color-mix(in oklab, var(--color-red-500) 50%, transparent)"],
		["red / 0.5", "color-mix(in oklab, red 50%, transparent)"],
		["red / 75%", "color-mix(in oklab, red 75%, transparent)"],
		// Full opacity is the colour itself, and an opacity past it is clamped to it.
		["var(--color-red-500) / 1", "var(--color-red-500)"],
		["var(--color-red-500) / 100%", "var(--color-red-500)"],
		["red / 1", "red"],
		["red / 200%", "red"],
		["red / 0", "color-mix(in oklab, red 0%, transparent)"],
		// An opacity that is not a number is the browser's to resolve.
		["red / abc", "color-mix(in oklab, red abc, transparent)"],
		["red / var(--o)", "color-mix(in oklab, red var(--o), transparent)"],
		[
			"var(--c) / calc(var(--o) * 1%)",
			"color-mix(in oklab, var(--c) calc(var(--o) * 1%), transparent)",
		],
		// No opacity keeps the implicit mix.
		["red /", "color-mix(in oklab, red, transparent)"],
		// The separator is the last `/` outside parentheses and strings.
		[
			"rgb(calc(255 / 2), 0, 0) / 0.5",
			"color-mix(in oklab, rgb(calc(255 / 2), 0, 0) 50%, transparent)",
		],
		["var(--c, calc(1 / 3)) / 50%", "color-mix(in oklab, var(--c, calc(1 / 3)) 50%, transparent)"],
		// A call inside it is compiled first.
		[
			"--theme(--color-blue-500) / 50%",
			"color-mix(in oklab, var(--color-blue-500) 50%, transparent)",
		],
		['red / "a/b"', 'color-mix(in oklab, red "a/b", transparent)'],
	])("--alpha(%s), with nothing reported", (args, expected) => {
		expect(functionValue(`--alpha(${args})`, THEME)).toBe(expected);
	});

	it.each(["--alpha(red)", "--alpha(red / 0.5"])(
		"passes %s through unchanged: no separator, or no close",
		(value) => {
			expect(functionValue(value)).toBe(value);
		},
	);

	it("compiles every call in a value", () => {
		expect(functionValue("background: --alpha(red / 0.5), --alpha(blue / 0.3)")).toBe(
			"background: color-mix(in oklab, red 50%, transparent), color-mix(in oklab, blue 30%, transparent)",
		);
	});

	// A CSS-wide keyword is not a `<color>`: `color-mix(in oklab, inherit 50%,
	// transparent)` is invalid CSS, and a browser drops the declaration holding
	// it. A declaration has to hold something, so the keyword the author wrote is
	// what is left — the same refusal the colour utilities answer by emitting no
	// rule at all.
	it.each(["inherit", "initial", "unset", "revert", "revert-layer"])(
		"leaves the CSS-wide keyword %s unwrapped",
		(keyword) => {
			expect(functionValue(`--alpha(${keyword} / 50)`)).toBe(keyword);
			expect(functionValue(`--alpha(${keyword} / var(--o))`)).toBe(keyword);
			expect(functionValue(`--alpha(${keyword} / )`)).toBe(keyword);
		},
	);
});

describe("--spacing()", () => {
	it.each([
		["4", "calc(4 * var(--spacing))"],
		["1.5", "calc(1.5 * var(--spacing))"],
		[".5", "calc(.5 * var(--spacing))"],
		["-2", "calc(-2 * var(--spacing))"],
		["1e2", "calc(1e2 * var(--spacing))"],
		["0", "0px"],
		["0.0", "0px"],
	])("--spacing(%s) is %s, with nothing reported", (arg, expected) => {
		expect(functionValue(`--spacing(${arg})`)).toBe(expected);
	});

	// `Number()` alone also reads "", hex, binary and octal, and Infinity — which
	// would emit `0px` or `calc(0x10 * var(--spacing))`.
	it.each(["abc", "calc(2 + 3)", "", "0x10", "0b101", "0o17", "Infinity", "-Infinity"])(
		"leaves --spacing(%s), which is no decimal number, as written, with RI-2005",
		(arg) => {
			const compiled = compileFunctions(`--spacing(${arg})`);
			expect(compiled.value).toBe(`--spacing(${arg})`);
			expect(withCode(compiled.found, "RI-2005")).toEqual([expect.stringContaining("non-numeric")]);
		},
	);

	it("compiles every call in a value", () => {
		expect(functionValue("padding: --spacing(2) --spacing(4)")).toBe(
			"padding: calc(2 * var(--spacing)) calc(4 * var(--spacing))",
		);
	});
});

describe("--theme()", () => {
	it("is var() for a name the theme writes", () => {
		expect(functionValue("--theme(--color-red-500)", THEME)).toBe("var(--color-red-500)");
		expect(
			functionValue(
				"color: --theme(--color-red-500); background: --theme(--color-blue-100)",
				THEME,
			),
		).toBe("color: var(--color-red-500); background: var(--color-blue-100)");
	});

	it("keeps a fallback, parentheses and all", () => {
		expect(functionValue("--theme(--color-custom, blue)")).toBe("var(--color-custom, blue)");
		expect(functionValue("--theme(--color-custom, rgb(255, 0, 0))")).toBe(
			"var(--color-custom, rgb(255, 0, 0))",
		);
	});

	it("keeps a fallback that ends in the word `inline`, and reads `inline` after any space", () => {
		// `inline` was found by a suffix test before the fallback was split off,
		// so `--theme(--display, inline)` — `display: inline` is a fallback like
		// any other — compiled to `var(--display,)` and reported a variable named
		// `--display,`; and a tab before the modifier was read as no modifier.
		expect(functionValue("--theme(--display, inline)")).toBe("var(--display, inline)");
		expect(functionValue("--theme(--display, block inline)")).toBe("var(--display, block inline)");
		const theme = themeOf("@breakpoint { md: 48rem; }");
		expect(functionValue("--theme(--breakpoint-md\tinline)", theme)).toBe("48rem");
		expect(functionValue("--theme(--breakpoint-md inline)", theme)).toBe("48rem");
	});

	it("inlines nothing for a name the theme does not write: var(), with RI-2002", () => {
		expect(compileFunctions("--theme(--breakpoint-md inline)")).toMatchObject({
			value: "var(--breakpoint-md)",
			codes: ["RI-2002"],
		});
	});

	it("compiles a palette the theme does not declare to its var() all the same, with RI-2001", () => {
		expect(compileFunctions("color: --theme(--color-error-500);")).toMatchObject({
			value: "color: var(--color-error-500);",
			codes: ["RI-2001"],
		});
	});

	it("knows a palette's stops, and no stop past the ramp (RI-2001)", () => {
		const theme = themeOf(BRAND_COLOR);
		expect(functionValue("--theme(--color-brand-500)", theme)).toBe("var(--color-brand-500)");
		expect(compileFunctions("--theme(--color-brand-99999)", theme).codes).toEqual(["RI-2001"]);
	});

	it.each([
		["an explicit colour", "@color { accent: oklch(0.72 0.21 330); }", "--color-accent"],
		[
			"a light/dark pair",
			"@color { surface: oklch(0.98 0.01 260) / oklch(0.15 0.01 260); }",
			"--color-surface",
		],
	])("knows %s as --color-{name}", (_case, css, name) => {
		expect(functionValue(`--theme(${name})`, themeOf(css))).toBe(`var(${name})`);
	});

	it("reads a non-ASCII colour name, as @color accepts one", () => {
		// One name grammar: `@color { café: … }` is accepted, so `--theme()` has
		// to read `--color-café-500` as that palette's stop rather than report
		// it missing while suggesting the identical name.
		const theme = themeOf("@color { café: 0.1 200; }");
		expect(functionValue("--theme(--color-café-500)", theme)).toBe("var(--color-café-500)");
		expect(functionValue("--theme(--color-café-450)", theme)).toBe("var(--color-café-450)");
		expect(compileFunctions("--theme(--color-cafe-500)", theme).warnings).toEqual([
			expect.stringContaining('Use "--color-café-500".'),
		]);
	});

	describe("resolves @duration and @ease tokens", () => {
		resolves(themeOf("@duration { fast: 120ms; } @ease { standard: ease-out; }"), {
			"--duration-fast": "120ms",
			"--ease-standard": "ease-out",
		});
	});

	it("resolves @duration and @ease tokens together in a value, and suggests the one misspelt", () => {
		const theme = themeOf("@duration { fast: 120ms; } @ease { standard: ease-out; }");
		expect(functionValue("opacity --theme(--duration-fast) --theme(--ease-standard)", theme)).toBe(
			"opacity var(--duration-fast) var(--ease-standard)",
		);
		expect(compileFunctions("--theme(--duration-fats)", theme).warnings).toEqual([
			expect.stringContaining('Use "--duration-fast".'),
		]);
	});

	describe("resolves every scale token that has a variable", () => {
		const theme = themeOf(
			"@breakpoint { md: 48rem; } @weight { bold: 700; } @tracking { tight: -0.025em; } @leading { snug: 1.375; } @blur { soft: 4px; } @z { modal: 100; } @opacity { dim: 0.5; } @rounded { roof: 24px; }",
		);
		resolves(theme, {
			"--breakpoint-md": "48rem",
			"--weight-bold": "700",
			"--tracking-tight": "-0.025em",
			"--leading-snug": "1.375",
			"--blur-soft": "4px",
			"--z-modal": "100",
			"--opacity-dim": "0.5",
			"--rounded-roof": "24px",
		});

		it("and suggests the one misspelt", () => {
			expect(compileFunctions("--theme(--weight-blod)", theme).warnings).toEqual([
				expect.stringContaining('Use "--weight-bold".'),
			]);
		});
	});

	describe("resolves a text size, its leading, a shadow, a radius and the spacing unit", () => {
		resolves(
			themeOf(
				"@text { lg: 1.25rem, 1.4; } @shadow { md: 0 4px 8px #0002; } @rounded { roof: 24px; }",
			),
			{
				"--text-lg": "1.25rem",
				"--text-lg-leading": "1.4",
				"--shadow-md": "0 4px 8px #0002",
				"--rounded-roof": "24px",
				"--spacing": "0.25rem",
			},
		);
	});

	it("resolves a font slot's variables, and refuses to inline them", () => {
		const theme = themeOf(
			'@font { display { family: "Lobster"; from: google; features: "ss01"; } }',
		);
		for (const name of ["--font-sans", "--font-display", "--font-display--features"]) {
			expect(functionValue(`--theme(${name})`, theme)).toBe(`var(${name})`);
		}
		expect(compileFunctions("--theme(--font-display inline)", theme)).toMatchObject({
			value: "var(--font-display)",
			warnings: [expect.stringContaining("can't be inlined")],
		});
		expect(compileFunctions("--theme(--font-heading)", theme).codes).toEqual(["RI-2001"]);
	});
});

describe("the substitution passes", () => {
	// `--theme(… inline)` writes text the theme holds, which may itself be a
	// call, so the functions are compiled again until nothing changes — one pass
	// per hop, at most MAX_CSS_FUNCTION_DEPTH. RI-2009 says a value ran out of
	// passes still changing; a chain that settles within them says nothing.

	/** A theme in which `--theme(--z-h0 inline)` takes `hops` passes to reach `1`. */
	const chain = (hops: number) =>
		themeOf(
			`@z { ${Array.from({ length: hops - 1 }, (_, i) => `h${i}: --theme(--z-h${i + 1} inline);`).join(" ")} h${hops - 1}: 1; }`,
		);

	it.each([2, 3, MAX_CSS_FUNCTION_DEPTH])("settle a chain %i hops long silently", (hops) => {
		expect(functionValue("--theme(--z-h0 inline)", chain(hops))).toBe("1");
	});

	it("report RI-2009 once for a chain longer than the passes, and keep where they stopped", () => {
		const hops = MAX_CSS_FUNCTION_DEPTH + 1;
		const compiled = compileFunctions("--theme(--z-h0 inline)", chain(hops));
		expect(compiled.value).toBe(`--theme(--z-h${hops - 1} inline)`);
		expect(withCode(compiled.found, "RI-2009")).toEqual([
			expect.stringContaining(`hasn't converged after ${MAX_CSS_FUNCTION_DEPTH} passes.`),
		]);
		expect(compiled.codes).toEqual(["RI-2009"]);
	});

	it("report RI-2009 once for a cycle, which never converges", () => {
		const cycle = themeOf("@z { a: --theme(--z-b inline); b: --theme(--z-a inline); }");
		expect(compileFunctions("--theme(--z-a inline)", cycle).codes).toEqual(["RI-2009"]);
	});
});

describe("a call a pass cannot read", () => {
	it("stays exactly as written, so it counts as no change", () => {
		expect(compileFunctions("--spacing( x )")).toMatchObject({
			value: "--spacing( x )",
			codes: ["RI-2005"],
		});
		expect(functionValue("--alpha( red )")).toBe("--alpha( red )");
	});

	it("is walked into, so a call in its argument still compiles", () => {
		expect(functionValue("--alpha(--spacing(2))")).toBe("--alpha(calc(2 * var(--spacing)))");
	});
});

/**
 * `--theme()` accepts a name only when `:root` declares the variable. A fluid
 * family bound used to be answered with the global bound as a fallback, so
 * `--theme(--fluid-text-min)` passed validation and emitted a variable no
 * stylesheet ever declared; a named range's bounds, which `:root` does write,
 * were not recognized at all.
 */
describe("--theme() with fluid bounds", () => {
	const GLOBAL = "@fluid { min: 20rem; max: 80rem; }";

	it("falls back to the global bound for a family bound @fluid never declared", () => {
		// The ramp reads its bound through the scope, then the family, then the
		// global bound, so that is what the variable form writes too. A bare `var(--fluid-text-min)` named a
		// variable no stylesheet declares, and RI-2001 rejected the one name the
		// subsystem does answer.
		const theme = themeOf(GLOBAL);
		expect(functionValue("--theme(--fluid-text-min)", theme)).toBe(
			"var(--fluid-scope-min, var(--fluid-text-min, var(--fluid-min)))",
		);
		expect(functionValue("--theme(--fluid-spacing-max)", theme)).toBe(
			"var(--fluid-scope-max, var(--fluid-spacing-max, var(--fluid-max)))",
		);
	});

	it("still reports a family bound with no global one, and a named range (RI-2001)", () => {
		// The chain has nothing to fall back to: `:root` declares neither end, so
		// the name is as undeclared as a misspelling.
		expect(
			compileFunctions("--theme(--fluid-text-min)", themeOf("@text { lg: 1.25rem, 1.4; }")),
		).toMatchObject({ value: "var(--fluid-text-min)", codes: ["RI-2001"] });
		expect(compileFunctions("--theme(--fluid-hero-min)", themeOf(GLOBAL))).toMatchObject({
			value: "var(--fluid-hero-min)",
			codes: ["RI-2001"],
		});
	});

	it("keeps an author's own fallback ahead of the global bound", () => {
		expect(functionValue("--theme(--fluid-text-min, 30rem)", themeOf(GLOBAL))).toBe(
			"var(--fluid-text-min, 30rem)",
		);
	});

	describe("accepts every bound :root writes, as a variable and inline", () => {
		resolves(
			themeOf(`${GLOBAL} @fluid text { min: 24rem; } @fluid hero { min: 30rem; max: 60rem; }`),
			{
				"--fluid-min": "20rem",
				"--fluid-max": "80rem",
				"--fluid-text-min": "24rem",
				"--fluid-text-max": "80rem",
				"--fluid-hero-min": "30rem",
				"--fluid-hero-max": "60rem",
			},
		);
	});

	it("writes the global bound inline for a family override nobody wrote", () => {
		// The inline form writes a literal where a variable cannot stand, so it
		// answers what the ramp uses: with no `@fluid text` block, the fluid
		// utilities read `var(--fluid-text-min, var(--fluid-min))`, which is the
		// global bound.
		const theme = themeOf(GLOBAL);
		expect(functionValue("--theme(--fluid-text-min inline)", theme)).toBe("20rem");
		expect(functionValue("--theme(--fluid-spacing-max inline)", theme)).toBe("80rem");
	});

	it("has no fallback for a named range, or for a family bound with no global one", () => {
		// `fluidBoundExpr` falls back to the global bound for `text` and
		// `spacing` only. The two forms report different codes, which
		// docs/diagnostics.md gives different meanings: the variable form names an
		// unknown token (RI-2001), the inline form a value it cannot write
		// (RI-2002).
		expect(compileFunctions("--theme(--fluid-hero-min inline)", themeOf(GLOBAL))).toMatchObject({
			value: "var(--fluid-hero-min)",
			codes: ["RI-2002"],
		});
		const bare = themeOf("@text { lg: 1.25rem, 1.4; }");
		expect(compileFunctions("--theme(--fluid-text-min inline)", bare)).toMatchObject({
			value: "var(--fluid-text-min)",
			codes: ["RI-2002"],
		});
		expect(compileFunctions("--theme(--fluid-text-min)", bare)).toMatchObject({
			value: "var(--fluid-text-min)",
			codes: ["RI-2001"],
		});
	});

	it.each(["@fluid text { unit: vw; }", "@fluid text { min: 24rem; }"])(
		"writes a plain var() once the family block exists, whichever end it states: %s",
		(block) => {
			// The fallback chain is for a family with no block at all. A block — even
			// one stating no bound — makes `:root` declare both of that family's
			// bounds, filled from the global range.
			const theme = themeOf(`${GLOBAL} ${block}`);
			expect(functionValue("--theme(--fluid-text-min)", theme)).toBe("var(--fluid-text-min)");
			expect(functionValue("--theme(--fluid-text-max)", theme)).toBe("var(--fluid-text-max)");
			expect(functionValue("--theme(--fluid-text-max inline)", theme)).toBe("80rem");
		},
	);
});

describe("one call's result feeding another", () => {
	it("is no RI-2005 for an argument another function resolves to a number", () => {
		// RI-2005 describes the result, not an intermediate pass.
		const theme = themeOf("@z { base: 4; modal: --theme(--z-base inline); } @leading { two: 2; }");
		expect(functionValue("--spacing(--theme(--z-base inline))", theme)).toBe(
			"calc(4 * var(--spacing))",
		);
		expect(functionValue("--spacing(--theme(--leading-two inline))", theme)).toBe(
			"calc(2 * var(--spacing))",
		);
		// Two hops: the inlined value is itself a --theme() call.
		expect(functionValue("--spacing(--theme(--z-modal inline))", theme)).toBe(
			"calc(4 * var(--spacing))",
		);
	});

	it("mixes the number an inlined opacity resolves to", () => {
		expect(
			functionValue(
				"--alpha(red / --theme(--opacity-dim inline))",
				themeOf("@opacity { dim: 0.5; }"),
			),
		).toBe("color-mix(in oklab, red 50%, transparent)");
	});

	it("reports an argument that stays non-numeric once, however many passes run", () => {
		const compiled = compileFunctions(
			"margin: --spacing(abc) --theme(--spacing) --alpha(red / 50%)",
		);
		expect(compiled.value).toBe(
			"margin: --spacing(abc) var(--spacing) color-mix(in oklab, red 50%, transparent)",
		);
		expect(withCode(compiled.found, "RI-2005")).toEqual([
			expect.stringContaining("--spacing(abc)"),
		]);
		expect(compiled.codes).toEqual(["RI-2005"]);
	});
});
