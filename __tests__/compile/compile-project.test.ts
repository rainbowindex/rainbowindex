/**
 * `compileProject`: its own options — `processCssFunctions`, `sources` — the
 * `@source` globs it parses, and which `@apply`s it collects the classes of.
 *
 * The later sections pin what other modules own, seen through a whole build,
 * each saying whose it is: a named entry of a scale and the built-in it
 * shadows, the utility block every directive that takes one compiles, RI-1106
 * and `@custom`.
 *
 * Every build here goes through the kit's `compileStylesheet`, its options
 * passed through, and is read by `codes` and `withCode(result, code)`, and its
 * stylesheet parsed (helpers/engine/compiled-css.ts).
 */

import { describe, expect, it } from "vitest";
import { DIRECTIVES } from "../../src/directives/registry.js";
import { isEntriesBody } from "../../src/directives/foundation.js";
import {
	atRules,
	declarationsOf,
	declared,
	readRules,
	rootVariables,
	ruleBody,
	rulesFor,
	ruleShapes,
} from "../helpers/engine/compiled-css.js";
import { parseError, ruleKinds } from "../helpers/kit/css-parse.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { rows } from "../helpers/kit/rows.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";

/** Every declaration `css` holds, at any depth, as the printer writes it. */
const declarationsIn = (css: string): string[] =>
	readRules(css).flatMap(({ declarations }) => declarations);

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
			expect(declarationsOf(userCSS, ".a"), String(given)).toEqual({
				margin: "calc(4 * var(--spacing))",
			});
			expect(declarationsOf(css, ".a"), String(given)).toEqual({
				margin: "calc(4 * var(--spacing))",
			});
		}
	});

	it("leaves them as written under `false`, in `userCSS` and in the stylesheet", async () => {
		const { userCSS, css } = await compiled(false);
		expect(declarationsOf(userCSS, ".a")).toEqual({ margin: "--spacing(4)" });
		expect(declarationsOf(css, ".a")).toEqual({ margin: "--spacing(4)" });
	});
});

describe("compileProject", () => {
	it("compiles CSS from provided source entries without filesystem access", async () => {
		const result = await compileStylesheet("", [], {
			sources: [{ content: '<div class="text-white p-4"></div>' }],
		});

		expect(rulesFor(result.css, "text-white")).toHaveLength(1);
		expect(result.classNames).toContain("p-4");
	});

	it("parses a brace-expansion @source glob and strips it from the output", async () => {
		const result = await compileStylesheet(entry('@source "src/**/*.{ts,tsx}";'), ["p-4"]);
		expect(result.theme.sources).toEqual([
			{ kind: "glob", pattern: "src/**/*.{ts,tsx}", negated: false },
		]);
		expect(rulesFor(result.css, "p-4")).toHaveLength(1);
		expect(atRules(result.css, "source")).toEqual([]);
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
			expect(rulesFor(result.css, "p-4")).toHaveLength(1);
		});

		it("emits no rule for a class only a @utility body applies", async () => {
			const result = await compileStylesheet(entry("@utility card { @apply p-4! m-2; }"), ["card"]);
			expect(result.classNames).not.toContain("p-4!");
			expect(result.classNames).not.toContain("m-2");
			expect(rulesFor(result.css, "p-4!")).toEqual([]);
			expect(rulesFor(result.css, "m-2")).toEqual([]);
			// The utility still carries both, and the token they read is still in
			// `:root` — the rules were the leak, not the declarations.
			expect(rootVariables(result.css)).toHaveProperty("--spacing");
			expect(rulesFor(result.css, "card").flatMap(({ declarations }) => declarations)).toContain(
				"padding: calc(4 * var(--spacing)) !important;",
			);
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
 * __tests__/scanner/brace-groups.test.ts's.
 */
describe("compileProject's sources", () => {
	it("report a brace group and compile no level of it (RI-1413)", async () => {
		const result = await compileStylesheet("", [], {
			sources: [{ path: "a.html", content: `<div class="p-1 hover:{flex sm:{hidden}}"></div>` }],
		});
		expect(result.codes).toEqual(["RI-1413"]);
		expect(result.classNames.filter((name) => /flex|hidden/.test(name))).toEqual([]);
		expect(declarationsIn(result.css)).not.toContain("display: flex;");
		expect(rulesFor(result.css, "p-1")).toHaveLength(1);
	});
});

/** A named radius through a whole build; how the family reads one is utilities/borders.test.ts's. */
describe("@rounded named radii", () => {
	it("emits the class and its token", async () => {
		const result = await compileMarkup("@rounded { roof: 24px; }", "rounded-roof");
		expect(rootVariables(result.css)["--rounded-roof"]).toBe("24px");
		expect(ruleBody(result.css, ".rounded-roof")).toBe("border-radius: 24px;");
	});

	it("keeps its token for a functional block that reads it, with no class of its own used", async () => {
		// That the block compiles is the functional-block table's, below.
		const css =
			"@rounded { roof: 24px; roof-minus-\\* { border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing)); } }";
		const result = await compileMarkup(css, "rounded-roof-minus-2");
		expect(rootVariables(result.css)["--rounded-roof"]).toBe("24px");
	});

	it("works through a corner suffix", async () => {
		const result = await compileMarkup("@rounded { roof: 24px; }", "rounded-tl-roof");
		expect(ruleBody(result.css, ".rounded-tl-roof")).toBe("border-start-start-radius: 24px;");
	});

	it("leaves the numeric scale alone", async () => {
		const result = await compileMarkup("@rounded { roof: 24px; }", "rounded-4");
		expect(ruleBody(result.css, ".rounded-4")).toBe(
			"border-radius: calc(4 * var(--spacing) * var(--ri-rounded-scale, 1));",
		);
	});
});

/** That a named entry takes a built-in's class over, and says so (RI-1124), is directives/builtin-shadowing.test.ts's. */
describe("a named entry replaces the built-in it shadows", () => {
	it("rounded-full", async () => {
		const result = await compileMarkup("@rounded { full: 30px; }", "rounded-full");
		expect(ruleBody(result.css, ".rounded-full")).toBe("border-radius: 30px;");
		expect(declarationsIn(result.css)).not.toContain("border-radius: calc(infinity * 1px);");
	});

	it("shadow-none", async () => {
		const result = await compileMarkup("@shadow { none: 0 0 9px lime; }", "shadow-none");
		// The theme entry wins over the built-in reset, and it is inlined with a
		// colour slot like any other named shadow — so the `:root` token is no
		// longer referenced and prunes away.
		expect(declarationsOf(result.css, ".shadow-none")["--ri-shadow"]).toBe(
			"0 0 9px var(--ri-shadow-color, lime)",
		);
		expect(declared(result.css, "shadow-none")).toEqual([]);
	});

	it("blur-none", async () => {
		const result = await compileMarkup("@blur { none: 7px; }", "blur-none");
		expect(declarationsOf(result.css, ".blur-none")["--ri-blur"]).toBe("blur(7px)");
	});

	it("duration-initial", async () => {
		const result = await compileMarkup("@duration { initial: 5s; }", "duration-initial");
		expect(ruleBody(result.css, ".duration-initial")).toBe("transition-duration: 5s;");
	});
});

/**
 * Each directive whose body lifts a colon-less `name { … }` block out as a
 * utility of its own class family, read from the registry, with that family's
 * prefix: a new one is compiled here by being registered. That a block is
 * lifted out, scale by scale, is directives/flat-scales.test.ts's.
 */
const BLOCK_FAMILIES = Object.entries(DIRECTIVES).flatMap(([directive, { body }]) => {
	const prefix = isEntriesBody(body) ? body.utilityBlocks?.prefix : null;
	return typeof prefix === "string" ? [[`@${directive}`, prefix] as const] : [];
});

describe("utility blocks in named-scale directives", () => {
	// A colon-less `name { … }` block defines a utility in that scale's own class
	// family, so the math sits beside the tokens it reads.
	describe("take a functional block, through a whole build", () => {
		rows(BLOCK_FAMILIES, async (directive, prefix) => {
			const cls = `${prefix}-probe-3`;
			const result = await compileMarkup(
				`${directive} { probe-\\* { --probe: calc(var(--value) * 2px); } }`,
				cls,
			);
			expect(result.codes).toEqual([]);
			expect(ruleBody(result.css, `.${cls}`)).toBe("--probe: calc(3 * 2px);");
		});
	});

	it("defines a static block too", async () => {
		const result = await compileMarkup(
			"@shadow { card { box-shadow: 0 1px 2px #0003; } }",
			"shadow-card",
		);
		expect(rulesFor(result.css, "shadow-card")).toHaveLength(1);
	});

	// The colon is what separates a utility block from a directive's own block
	// grammar, so both must survive in the same body.
	it("leaves @animate keyframes alone", async () => {
		const css =
			"@animate { spin2 { animation: spin2 1s linear infinite; @keyframes spin2 { from { rotate: 0deg; } to { rotate: 360deg; } } } slow-\\* { animation-duration: calc(var(--value) * 1s); } }";
		const result = await compileMarkup(css, "animate-spin2 animate-slow-3");
		expect(atRules(result.css, "keyframes").map(({ params }) => params)).toEqual(["spin2"]);
		expect(declared(result.css, "animate-spin2")).toEqual(["spin2 1s linear infinite"]);
		expect(rulesFor(result.css, "animate-slow-3")).toHaveLength(1);
	});

	it("leaves the @text comma grammar alone", async () => {
		const css = "@text { hero: 4rem, 1.1; step-\\* { font-size: calc(var(--value) * 1rem); } }";
		const result = await compileMarkup(css, "text-hero text-step-2");
		expect(rootVariables(result.css)).toMatchObject({
			"--text-hero": "4rem",
			"--text-hero-leading": "1.1",
		});
		expect(rulesFor(result.css, "text-step-2")).toHaveLength(1);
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
		expect(rootVariables(off.css)["--color-duo"]).toBe("#000000");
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

/** What a `@custom` block reads as is directives/custom.test.ts's; this is the rule a build writes from it. */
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
		expect(
			ruleShapes(result.css).filter(({ selector }) => selector.startsWith(".any-hover")),
		).toEqual([
			{
				wrappers: ["@media (any-hover: hover)"],
				selector: ".any-hover\\:underline:hover",
				declarations: ["text-decoration-line: underline;"],
			},
		]);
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
		expect(rulesFor(result.css, "hocus:underline").map(({ selector }) => selector)).toEqual([
			".hocus\\:underline:hover, .hocus\\:underline:focus",
		]);
		expect(atRules(result.css, "slot")).toEqual([]);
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
		expect(rulesFor(result.css, "deep:underline")).toEqual([]);
	});
});
