import { describe, expect, it } from "vitest";
import { parseError, ruleKinds } from "../helpers/css-parse.js";
import { withCode } from "../helpers/diagnostics.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { entry } from "../helpers/test-project.js";

/**
 * Every build here goes through the kit's `compileStylesheet`, its options
 * passed through, and is read by `codes` and `withCode(result, code)`.
 */

/** Compile `css` for a page whose one element carries `classes`, scanned as markup is. */
const compileMarkup = (css: string, classes: string) =>
	compileStylesheet(css, [], { sources: [{ content: `<div class="${classes}"></div>` }] });

describe("compileProject's processCssFunctions", () => {
	const compiled = (processCssFunctions?: boolean) =>
		compileStylesheet('@source "none";\n.a { margin: --spacing(4); }', [], {
			processCssFunctions,
		});

	it("compiles the CSS functions in the user's CSS unless told otherwise", async () => {
		for (const given of [undefined, true]) {
			const { userCSS, css } = await compiled(given);
			expect(userCSS).toContain("calc(4 * var(--spacing))");
			expect(css).not.toContain("--spacing(4)");
		}
	});

	it("leaves them as written under `false`, in `userCSS` and in the stylesheet", async () => {
		const { userCSS, css } = await compiled(false);
		expect(userCSS).toContain("--spacing(4)");
		expect(css).toContain("--spacing(4)");
	});
});

describe("compileProject", () => {
	it("compiles CSS from provided source entries without filesystem access", async () => {
		const result = await compileStylesheet("", [], {
			sources: [{ content: '<div class="text-white p-4"></div>' }],
		});

		expect(result.css).toContain(".text-white");
		expect(result.classNames).toContain("p-4");
	});

	it("parses a brace-expansion @source glob and strips it from the output", async () => {
		const result = await compileStylesheet(entry('@source "src/**/*.{ts,tsx}";'), ["p-4"]);
		expect(result.theme.sources).toEqual([
			{ kind: "glob", pattern: "src/**/*.{ts,tsx}", negated: false },
		]);
		expect(result.css).toContain(".p-4");
		expect(result.css).not.toContain("@source");
		expect(result.codes).toEqual([]);
	});

	// Which tokens reach the token layer — the stop an explicit or a pair colour
	// is written as, an inline palette's stops a [data-theme] override reads —
	// is token-layer.test.ts's demand table.

	describe("which @apply directives name classes the project uses", () => {
		// A stylesheet's own `@apply` is expanded by the PostCSS plugin after the
		// generated CSS is assembled, so the classes it names have to be compiled
		// for their tokens to reach the token layer. A `@utility` body's `@apply`
		// is expanded by the utility itself, and its classes are not classes the
		// project uses — collecting them emitted a standalone rule for each.
		it("compiles the classes a stylesheet rule applies", async () => {
			const result = await compileStylesheet(entry(".panel { @apply p-4 m-2; }"));
			expect(result.classNames).toEqual(expect.arrayContaining(["p-4", "m-2"]));
			expect(result.css).toContain(".p-4");
		});

		it("emits no rule for a class only a @utility body applies", async () => {
			const result = await compileStylesheet(entry("@utility card { @apply p-4! m-2; }"), ["card"]);
			expect(result.classNames).not.toContain("p-4!");
			expect(result.classNames).not.toContain("m-2");
			expect(result.css).not.toMatch(/^\.p-4\\!\s*\{/m);
			expect(result.css).not.toMatch(/^\.m-2\s*\{/m);
			// The utility still carries both, and the token they read is still in
			// `:root` — the rules were the leak, not the declarations.
			expect(result.css).toContain("--spacing:");
			expect(result.css).toMatch(/\.card \{[^}]*padding: calc\(4 \* var\(--spacing\)\) !important/);
		});

		it("reports an unknown variant in a @utility body once, in the utility's words", async () => {
			const result = await compileStylesheet(entry("@utility card { @apply nosuchvariant:p-4; }"), [
				"card",
			]);
			expect(withCode(result, "RI-1004")).toEqual([expect.stringContaining('@utility "card"')]);
		});
	});
});

/**
 * The source texts `compileProject` is handed: scanned as the files on disk
 * are, and what the scanner says about them reported on the compile's result
 * rather than dropped. What the scanner reads of them is
 * __tests__/scanner/variant-groups.test.ts's.
 */
describe("compileProject's sources", () => {
	it("report a brace group and compile no level of it (RI-1413)", async () => {
		const result = await compileStylesheet("", [], {
			sources: [{ path: "a.html", content: `<div class="p-1 hover:{flex sm:{hidden}}"></div>` }],
		});
		expect(result.codes).toEqual(["RI-1413"]);
		expect(result.classNames.filter((name) => /flex|hidden/.test(name))).toEqual([]);
		expect(result.css).not.toContain("display: flex");
		expect(result.css).toContain(".p-1");
	});
});

describe("@rounded named radii", () => {
	it("emits the class and its token", async () => {
		const result = await compileMarkup("@rounded { roof: 24px; }", "rounded-roof");
		expect(result.css).toContain("--rounded-roof: 24px;");
		expect(result.css).toMatch(/\.rounded-roof\s*\{\s*border-radius:\s*24px;/);
	});

	it("keeps its token for a functional block that reads it, with no class of its own used", async () => {
		// That the block compiles is the functional-block table's, below.
		const css =
			"@rounded { roof: 24px; roof-minus-\\* { border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing)); } }";
		const result = await compileMarkup(css, "rounded-roof-minus-2");
		expect(result.css).toContain("--rounded-roof: 24px;");
	});

	it("works through a corner suffix", async () => {
		const result = await compileMarkup("@rounded { roof: 24px; }", "rounded-tl-roof");
		expect(result.css).toContain("border-start-start-radius: 24px");
	});

	it("leaves the numeric scale alone", async () => {
		const result = await compileMarkup("@rounded { roof: 24px; }", "rounded-4");
		expect(result.css).toContain("calc(4 * var(--spacing) * var(--ri-rounded-scale, 1))");
	});
});

describe("a named entry replaces the built-in it shadows", () => {
	it("rounded-full", async () => {
		const result = await compileMarkup("@rounded { full: 30px; }", "rounded-full");
		expect(result.css).toMatch(/\.rounded-full\s*\{\s*border-radius:\s*30px;/);
		expect(result.css).not.toContain("calc(infinity * 1px)");
	});

	it("shadow-none", async () => {
		const result = await compileMarkup("@shadow { none: 0 0 9px lime; }", "shadow-none");
		// The theme entry wins over the built-in reset, and it is inlined with a
		// colour slot like any other named shadow — so the `:root` token is no
		// longer referenced and prunes away.
		expect(result.css).toContain("--ri-shadow: 0 0 9px var(--ri-shadow-color, lime)");
		expect(result.css).not.toContain("--shadow-none:");
	});

	it("blur-none", async () => {
		const result = await compileMarkup("@blur { none: 7px; }", "blur-none");
		expect(result.css).toContain("--ri-blur: blur(7px)");
	});

	it("duration-initial", async () => {
		const result = await compileMarkup("@duration { initial: 5s; }", "duration-initial");
		expect(result.css).toContain("transition-duration: 5s");
	});
});

describe("utility blocks in named-scale directives", () => {
	// A colon-less `name { … }` block defines a utility in that scale's own class
	// family, so the math sits beside the tokens it reads.
	it.each([
		[
			"@rounded",
			"@rounded { roof: 24px; roof-minus-\\* { border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing)); } }",
			"rounded-roof-minus-2",
			"calc(var(--rounded-roof) - 2 * var(--spacing))",
		],
		[
			"@shadow",
			"@shadow { lifted-\\* { box-shadow: 0 calc(var(--value) * 2px) 8px #0003; } }",
			"shadow-lifted-3",
			"0 calc(3 * 2px) 8px #0003",
		],
		[
			"@blur",
			"@blur { half-\\* { filter: blur(calc(var(--value) * 1px)); } }",
			"blur-half-4",
			"blur(calc(4 * 1px))",
		],
		["@z", "@z { over-\\* { z-index: calc(900 + var(--value)); } }", "z-over-5", "calc(900 + 5)"],
		[
			"@leading",
			"@leading { snug-\\* { line-height: calc(1 + var(--value) * 0.1); } }",
			"leading-snug-3",
			"calc(1 + 3 * 0.1)",
		],
		[
			"@tracking",
			"@tracking { wider-\\* { letter-spacing: calc(var(--value) * 0.01em); } }",
			"tracking-wider-4",
			"calc(4 * 0.01em)",
		],
		[
			"@opacity",
			"@opacity { step-\\* { opacity: calc(var(--value) * 0.1); } }",
			"opacity-step-4",
			"calc(4 * 0.1)",
		],
		[
			"@duration",
			"@duration { beats-\\* { transition-duration: calc(var(--value) * 120ms); } }",
			"duration-beats-2",
			"calc(2 * 120ms)",
		],
		[
			"@ease",
			"@ease { back-\\* { transition-timing-function: cubic-bezier(0.2, 0, 0, calc(1 + var(--value) * 0.2)); } }",
			"ease-back-2",
			"calc(1 + 2 * 0.2)",
		],
		[
			"@weight",
			"@weight { over-\\* { font-weight: calc(400 + var(--value) * 100); } }",
			"font-over-3",
			"calc(400 + 3 * 100)",
		],
		[
			"@text",
			"@text { step-\\* { font-size: calc(1rem + var(--value) * 0.25rem); } }",
			"text-step-4",
			"calc(1rem + 4 * 0.25rem)",
		],
		[
			"@animate",
			"@animate { slow-\\* { animation-duration: calc(var(--value) * 1s); } }",
			"animate-slow-3",
			"calc(3 * 1s)",
		],
	])("%s takes a functional block", async (_label, css, cls, expected) => {
		const result = await compileMarkup(css, cls);
		expect(result.css).toContain(`.${cls} {`);
		expect(result.css).toContain(expected);
	});

	it("defines a static block too", async () => {
		const result = await compileMarkup(
			"@shadow { card { box-shadow: 0 1px 2px #0003; } }",
			"shadow-card",
		);
		expect(result.css).toContain(".shadow-card {");
	});

	// The colon is what separates a utility block from a directive's own block
	// grammar, so both must survive in the same body.
	it("leaves @animate keyframes alone", async () => {
		const css =
			"@animate { spin2 { animation: spin2 1s linear infinite; @keyframes spin2 { from { rotate: 0deg; } to { rotate: 360deg; } } } slow-\\* { animation-duration: calc(var(--value) * 1s); } }";
		const result = await compileMarkup(css, "animate-spin2 animate-slow-3");
		expect(result.css).toContain("@keyframes spin2");
		expect(result.css).toContain("--animate-spin2");
		expect(result.css).toContain(".animate-slow-3 {");
	});

	it("leaves the @text comma grammar alone", async () => {
		const css = "@text { hero: 4rem, 1.1; step-\\* { font-size: calc(var(--value) * 1rem); } }";
		const result = await compileMarkup(css, "text-hero text-step-2");
		expect(result.css).toContain("--text-hero: 4rem;");
		expect(result.css).toContain("--text-hero-leading: 1.1;");
		expect(result.css).toContain(".text-step-2 {");
	});
});

/**
 * RI-1106 through a whole build: what the build hands the contrast check — the
 * classes and the project's own CSS that write a colour as text, the theme's
 * dark mode — and that its findings reach the result. How a colour is measured
 * is theme/contrast.test.ts's.
 */
describe("RI-1106 through a whole build", () => {
	// oklch(0.7 0 0) reaches |Lc| 52 on paper and 50 on ink: text on neither.
	const PALETTE = "@color { fill: oklch(0.7 0 0); duo: #000000 / oklch(0.7 0 0); }";
	// A generative palette, whose stop 500 is mid-tone: no text on either pole.
	const RAMP = "@color { brand: 0.15 250; }";

	it("measures what a utility writes as text, and only that", async () => {
		const result = await compileMarkup(
			`${PALETTE}\n${RAMP}`,
			"text-fill text-duo text-brand-500 bg-brand-400",
		);
		const found = withCode(result, "RI-1106");
		expect(found).toHaveLength(3);
		expect(found[0]).toContain('"brand-500"');
		expect(found[1]).toContain("The dark side");
		expect(found[2]).toContain('@color "fill"');
	});

	it("stays quiet where the same colours are only fills", async () => {
		// The gate that keeps a shipped theme silent: `bg-success-solid` is a
		// button fill whose label carries its own token, and a mid-tone fill is
		// unreadable as text by design — `bg-brand-500`, the most ordinary fill
		// there is, used to warn. A warning a consumer cannot act on is worse
		// than none.
		const result = await compileMarkup(
			`${PALETTE}\n${RAMP}`,
			"bg-fill border-fill ring-duo caret-fill bg-brand-500 text-white hover:bg-brand-400",
		);
		expect(withCode(result, "RI-1106")).toEqual([]);
	});

	it("measures an alias by the colour at the end of its chain, in the alias's own names", async () => {
		// The entry an alias points at is measured only where IT is written as
		// text, which for a token that exists to be aliased is nowhere — so
		// skipping the alias left the gate silent for the class the page uses.
		const alias = "@color { fill: oklch(0.7 0 0); body: fill; }";
		const found = withCode(await compileMarkup(alias, "text-body"), "RI-1106");
		expect(found).toHaveLength(1);
		expect(found[0]).toContain('@color "body"');
		expect(found[0]).toContain("The value `oklch(0.7 0 0)`");
		// A stop read through an alias keeps the ramp's advice, in the alias's own
		// class names.
		const ramp = withCode(
			await compileMarkup(`${RAMP}\n@color { accent: brand; }`, "text-accent-500"),
			"RI-1106",
		);
		expect(ramp).toHaveLength(1);
		expect(ramp[0]).toContain('"accent-500"');
		expect(ramp[0]).toContain("such as accent-");
		// Still a gate, not a sweep: the same alias as a fill says nothing.
		expect(withCode(await compileMarkup(alias, "bg-body"), "RI-1106")).toEqual([]);
	});

	it("measures under the project's dark mode", async () => {
		// `mode: off` writes the pair's light value only (theming.md), so the
		// build says nothing about the dark side it dropped.
		const off = await compileMarkup(`@color dark { mode: off; }\n${PALETTE}`, "text-duo");
		expect(off.css).toContain("--color-duo: #000000;");
		expect(withCode(off, "RI-1106")).toEqual([]);
		const on = withCode(await compileMarkup(PALETTE, "text-duo"), "RI-1106");
		expect(on).toEqual([expect.stringContaining("The dark side")]);
	});

	it("reads the project's own CSS as well as its utilities", async () => {
		// `color: var(--color-…)` written by hand is the build writing that colour
		// as text every bit as much as `text-…` is. The stop half of the check
		// always saw this CSS; the role half did not.
		const asText = await compileStylesheet(
			`${RAMP}\n@color { fill: oklch(0.7 0 0); }\n.hero { color: var(--color-brand-500); }\n.note { color: var(--color-fill); }`,
		);
		expect(withCode(asText, "RI-1106")).toHaveLength(2);
		const asFill = await compileStylesheet(
			`${RAMP}\n@color { fill: oklch(0.7 0 0); }\n.hero { background: var(--color-brand-500); border-color: var(--color-fill); }`,
		);
		expect(withCode(asFill, "RI-1106")).toEqual([]);
	});
});

describe("a @custom block through a whole build", () => {
	it("wraps the rule in the at-rule AND the selector the block states", async () => {
		// Tailwind documents this exact variant, and the migrator passes it
		// through. It used to emit `@media (any-hover: hover) \n &:hover` as one
		// prelude — invalid, so the whole rule was dropped, and `:hover` with it.
		const result = await compileStylesheet(
			entry("@custom any-hover {\n\t@media (any-hover: hover) {\n\t\t&:hover { @slot; }\n\t}\n}\n"),
			["any-hover:underline"],
		);
		expect(result.codes).toEqual([]);
		expect(result.css).toContain("@media (any-hover: hover) {");
		expect(result.css).toContain(".any-hover\\:underline:hover {");
		// One declaration block inside one media query, as lightningcss reads it.
		expect(parseError(result.css)).toBeNull();
		const rules = ruleKinds(result.css);
		expect(rules).toContain("media");
		expect(rules).toContain("style");
	});

	it("joins several @slots into one selector list", async () => {
		const result = await compileStylesheet(
			entry("@custom hocus {\n\t&:hover { @slot; }\n\t&:focus { @slot; }\n}\n"),
			["hocus:underline"],
		);
		expect(result.codes).toEqual([]);
		expect(result.css).toContain(".hocus\\:underline:hover, .hocus\\:underline:focus {");
		expect(result.css).not.toContain("@slot");
	});

	it("says what it cannot represent instead of emitting a broken rule", async () => {
		const result = await compileStylesheet(
			entry(
				"@custom deep {\n\t@media print { @supports (display: grid) { &:hover { @slot; } } }\n}\n",
			),
			["deep:underline"],
		);
		// And the class is dropped rather than emitted with a mangled prelude.
		expect(result.codes).toEqual(["RI-1052", "RI-1004"]);
		expect(result.css).not.toContain("deep\\:underline");
	});
});
