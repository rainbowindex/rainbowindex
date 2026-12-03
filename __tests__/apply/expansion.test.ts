/**
 * What an applied class becomes where `@apply` wrote it
 * (integrations/postcss/apply.ts): declarations of the rule, a nested block
 * per variant, a sibling rule for a utility that targets children, a `group-*`
 * rule against the ancestor that declares the group, a custom utility's body —
 * and the font-weight check that runs over the list.
 */

import { describe, expect, it } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { applyTo } from "../helpers/apply.js";
import { collapse, ruleBody } from "../helpers/compiled-css.js";
import { compileClasses, ruleText } from "../helpers/rules.js";
import { expectInOrder } from "../helpers/rows.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { themeOf } from "../helpers/theme.js";
import {
	APPLY_ENTRY,
	applyDepthLimit,
	applyEntry,
	CYCLE,
	circularApply,
	markupBody,
	markupRuleBody,
	scalesTheme,
	utilityRule,
} from "./kit.js";

/** A rule emitted with no selector at all — never valid output. */
const EMPTY_SELECTOR = /(^|\n)\s*\{/;

describe("a utility that targets children", () => {
	it("is a sibling rule after the parent", async () => {
		const { css, codes } = await applyEntry(".row { @apply flex space-x-4; }");
		expect(codes).toEqual([]);
		expect(ruleBody(css, ".row")).toBe(markupRuleBody("flex"));
		expect(ruleBody(css, ":where(.row > :not(:last-child))")).toBe(markupRuleBody("space-x-4"));
		expectInOrder(css, [".row {", ":where(.row > :not(:last-child))"]);
	});

	it("stays inside its variant's rule", async () => {
		const { css } = await applyEntry(".row { @apply hover:space-x-4; }");
		expect(css).toContain(".row:hover");
		expect(css).toContain(":where(& > :not(:last-child))");
	});

	it("shares one rule with another that targets the same children", async () => {
		const { css } = await applyEntry(".row { @apply space-x-4 divide-x; }");
		expect(css.match(/\.row > :not\(:last-child\)/g)).toHaveLength(1);
	});
});

describe("a variant on an applied class", () => {
	it("wraps a responsive class in its media query", async () => {
		expect((await applyEntry(".x { @apply md:flex; }")).css).toMatch(
			/@media[^{]*\{[\s\S]*\.x[\s\S]*display:\s*flex/,
		);
	});

	it("emits a starting-style class as a nested @starting-style block", async () => {
		expect((await applyEntry(".x { @apply starting:opacity-0; }")).css).toMatch(
			/@starting-style[\s\S]*opacity/,
		);
	});

	it("keeps distinct variant stacks in separate rules", async () => {
		const { css } = await applyEntry(".x { @apply hover:flex focus:grid; }");
		expect(css).toContain(".x:hover");
		expect(css).toContain(".x:focus");
	});

	it("carries `!` into the declarations it emits", async () => {
		expect((await applyEntry(".x { @apply hover:flex!; }")).css).toMatch(
			/display:\s*flex\s*!important/,
		);
	});

	// The `!` after a group is the group's, so every class in it is important.
	// It was the last class's alone: `p-4` here applied without it.
	it("carries a group's `!` into every class of the group, a nested group's too", async () => {
		const { css, codes } = await applyEntry(".x { @apply hover:(p-4 md:(m-2)! flex)!; }");
		expect(codes).toEqual([]);
		for (const declaration of [
			/padding:[^;]*!important/,
			/margin:[^;]*!important/,
			/display:\s*flex\s*!important/,
		]) {
			expect(css).toMatch(declaration);
		}
		expect(css).not.toMatch(/!important\s*!important/);
	});

	// A brace ends the statement where CSS ends an at-rule's prelude, and what
	// stands before it is a class nothing answers.
	it("applies nothing past a brace after a variant's colon", async () => {
		const compiled = await compileStylesheet(`${APPLY_ENTRY}.x { @apply hover:{p-4}! m-1; }`);
		expect(compiled.codes).toEqual(["RI-1005"]);
		expect(compiled.classNames).not.toContain("hover:p-4");
	});
});

describe("a variant on an applied class in a rule with a comma-separated selector", () => {
	it("is applied to every branch, as a suffix", () => {
		const { css, codes } = applyTo("a, button { @apply hover:text-white; }");
		expect(codes).toEqual([]);
		expect(css).toMatch(/a:hover\s*,\s*button:hover\s*\{/);
		expect(css).not.toMatch(/(^|\n)\s*a\s*,\s*button:hover\s*\{/);
	});

	it("is applied to every branch, as a @custom variant's `&` replacement", () => {
		const { css, codes } = applyTo(
			"a, button { @apply hocus:text-white; }",
			themeOf("@custom hocus { &:hover, &:focus { @slot; } }"),
		);
		expect(codes).toEqual([]);
		for (const selector of ["a:hover", "button:hover", "a:focus", "button:focus"]) {
			expect(css).toContain(selector);
		}
	});
});

describe("a group-* variant", () => {
	it("is rewritten against the ancestor that declares `@apply group`", async () => {
		const { css } = await applyEntry(
			'[data-slot="card"] {\n\t@apply group;\n\t.title { @apply group-hover:underline; }\n}',
		);
		// The rule is emitted at the document root with the group root's real
		// selector, not the literal `.group` class.
		expect(css).toContain('[data-slot="card"]:hover .title');
	});

	it("takes one branch per selector of a comma-separated group root", async () => {
		const { css } = await applyEntry(
			".card, .panel {\n\t@apply group;\n\t.title { @apply group-hover:underline; }\n}",
		);
		expect(css).toContain(".card:hover");
		expect(css).toContain(".panel:hover");
	});

	it("lands on the element itself when the group marker is in the same rule", async () => {
		// The group root is the @apply's own rule, so the ancestor walk matches on
		// its first step instead of climbing. There is no descendant to target:
		// not `.self:hover .self`.
		const { css, codes } = await applyEntry(".self { @apply group group-hover:underline; }");
		expect(codes).toEqual([]);
		expect(ruleBody(css, ".self:hover")).toBe(markupRuleBody("underline"));
		expect(css).not.toMatch(EMPTY_SELECTOR);
	});

	it("lands on the group root from a nested `&` block of it", async () => {
		// The same shape reached by climbing instead of matching in place.
		const { css } = await applyEntry(".card { @apply group; & { @apply group-hover:underline; } }");
		expect(ruleBody(css, ".card:hover")).toBe(markupRuleBody("underline"));
		expect(css).not.toMatch(EMPTY_SELECTOR);
	});

	it("hoists a variant that shares its @apply, so source order decides the cascade", async () => {
		const { css } = await applyEntry(
			".card {\n\t@apply group;\n\t.title { @apply group-hover:underline hover:italic; }\n}",
		);
		expect(css).toContain(".card:hover .title");
		expect(css).toContain(".card .title:hover");
	});

	// The state goes onto the group root where it stands in the nesting chain,
	// and the chain is composed once. Composed first and taken apart again by
	// prefix, a compound below the root was joined to it as a descendant:
	// `.card:hover :focus-visible`, any focused element inside a hovered card.
	it.each([
		[
			".card { @apply group; &:focus-visible { @apply group-hover:underline; } }",
			".card:hover:focus-visible",
		],
		[
			".card { @apply group; &.active { a { @apply group-hover:underline; } } }",
			".card:hover.active a",
		],
		[".card { @apply group; .x & { @apply group-hover:underline; } }", ".x .card:hover"],
		[".card { @apply group; & + .y { @apply group-hover:underline; } }", ".card:hover + .y"],
		[
			".card, .panel { @apply group; &:focus { @apply group-hover:underline; } }",
			".card:hover:focus, .panel:hover:focus",
		],
		[
			".a { .card { @apply group; .title { @apply group-hover:underline; } } }",
			".a .card:hover .title",
		],
		[
			".card { @apply group; .title { @apply group-hover:group-focus:underline; } }",
			".card:hover:focus .title",
		],
	])("lands where the nesting puts the rule: %s", (stylesheet, selector) => {
		const { root, codes } = applyTo(stylesheet);
		expect(codes).toEqual([]);
		// Emitted at the document root, the one rule there that declares anything.
		const placed = root.nodes.flatMap((node) =>
			node.type === "rule" && node.some((child) => child.type === "decl") ? [node.selector] : [],
		);
		expect(placed).toEqual([selector]);
	});

	it("is left against `.group` when no ancestor declares the marker", async () => {
		expect((await applyEntry(".title { @apply group-hover:underline; }")).css).toContain(
			".group:hover",
		);
	});
});

describe("an applied custom utility", () => {
	it("expands its body once, not twice", async () => {
		const { css } = await applyEntry("@utility card { @apply flex; }\n.x { @apply card; }");
		expect(ruleBody(css, ".x").match(/display: flex/g)).toHaveLength(1);
	});

	it("emits its nested block as native CSS nesting, inside a variant wrapper too", async () => {
		const panel = "@utility panel { color: red; &:hover { color: blue; } }";
		const plain = (await applyEntry(`${panel}\n.x { @apply panel; }`)).css;
		expect(plain).toContain("&:hover");
		expect(plain).toContain("color: blue");
		expect((await applyEntry(`${panel}\n.x { @apply md:panel; }`)).css).toMatch(
			/@media[\s\S]*&:hover[\s\S]*color: blue/,
		);
	});

	it("expands an @apply inside its nested block", async () => {
		expect(
			(
				await applyEntry(
					"@utility panel { color: red; &:hover { @apply flex; } }\n.x { @apply panel; }",
				)
			).css,
		).toMatch(/\.x \{[\s\S]*&:hover \{[\s\S]*display: flex/);
	});

	it("reports a circular @apply between two (RI-1005)", async () => {
		const { warnings } = await applyEntry(`${CYCLE}\n.x { @apply one; }`);
		expect(warnings).toEqual([circularApply("one")]);
	});

	it("reports nesting past the depth limit (RI-1005)", async () => {
		const chain = Array.from(
			{ length: 8 },
			(_, i) => `@utility u${i} { color: red; @apply u${i + 1}; }`,
		).join("\n");
		const { warnings } = await applyEntry(
			`${chain}\n@utility u8 { color: green; }\n.x { @apply u0; }`,
		);
		expect(warnings).toEqual([applyDepthLimit("u5")]);
	});
});

describe("an @apply in an @utility body, compiled as a class", () => {
	it("gives each variant stack its own block, and keeps unvarianted classes on the rule", () => {
		expect(
			utilityRule(
				"link",
				scalesTheme(
					"@utility link { @apply underline hover:no-underline focus-visible:outline-2; }",
				),
			),
		).toBe(
			`.link { ${markupBody("underline")}; &:hover { ${markupBody("no-underline")} } &:focus-visible { ${markupBody("outline-2")} } }`,
		);
	});

	it("nests a stacked variant's at-rule around its selector", () => {
		expect(utilityRule("card", scalesTheme("@utility card { @apply md:hover:p-8; }"))).toBe(
			`.card { @media (min-width: 48rem) { &:hover { ${markupBody("p-8")} } } }`,
		);
	});

	it("drops a class with an unknown variant rather than applying it unconditionally (RI-1004)", () => {
		const { css, codes } = compileClasses(
			["card"],
			scalesTheme("@utility card { @apply p-2 nosuchvariant:p-8; }"),
		);
		expect(codes).toEqual(["RI-1004"]);
		expect(collapse(css)).toBe(`.card { ${markupBody("p-2")} }`);
	});

	it("expands a variant group exactly as the spelled-out classes expand", () => {
		// The group is one token to anything that splits on whitespace, and a
		// resolver handed `hover:(underline)` whole resolves nothing: the group
		// used to vanish from the utility, leaving only the classes beside it.
		const rule = (body: string) =>
			ruleText("card", scalesTheme(`@utility card { @apply ${body}; }`));
		expect(rule("p-4 hover:(underline)")).toBe(rule("p-4 hover:underline"));
		expect(rule("hover:(underline p-8)")).toBe(rule("hover:underline hover:p-8"));
	});

	// The rules a body's variant classes emit, by body: one block per variant
	// stack of one statement, holding its classes in cascade order, as a
	// stylesheet `@apply` emits one rule (cascade/apply.ts,
	// `bucketAppliedClasses`). A block per class would give `refused:(a b)` two
	// blocks of one selector. The body's own nested rules come after the
	// applied ones, wherever they are written: the parsed body keeps a level's
	// statements and its blocks in two lists. The theme declares a state of its
	// own and a utility that nests a block; the scales fixture holds the
	// breakpoint. A block holds what markup compiles its classes to, listed in
	// cascade order.
	const BODY_THEME =
		"@custom refused (&:is(:disabled, [data-disabled]));\n@utility edge { color: red; @media (forced-colors: active) { color: GrayText; } }\n";
	const P8_UNDERLINE = markupBody(["p-8", "underline"]);
	const UNDERLINE = markupBody("underline");
	const SPACE_DIVIDE = markupBody(["space-x-4", "divide-x"]);
	it.each([
		[
			"two classes under one variant",
			"@apply hover:underline hover:p-8;",
			`.card { &:hover { ${P8_UNDERLINE} } }`,
		],
		["a variant group", "@apply hover:(underline p-8);", `.card { &:hover { ${P8_UNDERLINE} } }`],
		[
			"a group under a state of the theme's",
			"@apply refused:(underline p-8);",
			`.card { &:is(:disabled, [data-disabled]) { ${P8_UNDERLINE} } }`,
		],
		[
			"two stacks, written interleaved",
			"@apply hover:underline focus:p-8 hover:p-2;",
			`.card { &:hover { ${markupBody(["p-2", "underline"])} } &:focus { ${markupBody("p-8")} } }`,
		],
		[
			"an at-rule variant",
			"@apply md:underline md:p-8;",
			`.card { @media (min-width: 48rem) { ${P8_UNDERLINE} } }`,
		],
		[
			"a stack of an at-rule and a state",
			"@apply md:hover:underline md:hover:p-8;",
			`.card { @media (min-width: 48rem) { &:hover { ${P8_UNDERLINE} } } }`,
		],
		[
			"a class with no variant beside them",
			"@apply p-2 hover:underline hover:p-8;",
			`.card { ${markupBody("p-2")}; &:hover { ${P8_UNDERLINE} } }`,
		],
		[
			"two classes that declare under one child selector",
			"@apply space-x-4 divide-x;",
			`.card { :where(& > :not(:last-child)) { ${SPACE_DIVIDE} } }`,
		],
		[
			"the same, under a variant",
			"@apply hover:space-x-4 hover:divide-x;",
			`.card { &:hover { :where(& > :not(:last-child)) { ${SPACE_DIVIDE} } } }`,
		],
		[
			"a custom utility that nests a block, under a variant",
			"@apply hover:(edge underline);",
			`.card { &:hover { color: red; ${UNDERLINE}; @media (forced-colors: active) { color: GrayText } } }`,
		],
		[
			"a group carrying `!`",
			"@apply hover:(underline p-8)!;",
			`.card { &:hover { ${markupBody(["p-8!", "underline!"])} } }`,
		],
		[
			"`starting:`",
			"@apply starting:opacity-0 starting:p-8;",
			`.card { @starting-style { ${markupBody(["p-8", "opacity-0"])} } }`,
		],
		[
			"one variant in two statements",
			"@apply hover:underline; @apply hover:p-8;",
			`.card { &:hover { ${UNDERLINE} } &:hover { ${markupBody("p-8")} } }`,
		],
		[
			"a variant, then a nested rule of its selector",
			"@apply hover:underline; &:hover { padding: 0; }",
			`.card { &:hover { ${UNDERLINE} } &:hover { padding: 0 } }`,
		],
		[
			"a nested rule, then a variant of its selector",
			"&:hover { padding: 0; } @apply hover:underline;",
			`.card { &:hover { ${UNDERLINE} } &:hover { padding: 0 } }`,
		],
	])("emits %s as these rules", (_name, body, rules) => {
		const theme = scalesTheme(`${BODY_THEME}@utility card { ${body} }`);
		const { css, codes } = compileClasses(["card"], theme);
		expect(codes).toEqual([]);
		expect(collapse(css)).toBe(rules);
	});

	it("emits a variant with a second form as these rules", () => {
		// `dark:` under the appearance strategy is two rules, one per world.
		const theme = scalesTheme(
			"@color dark { variant: appearance; }\n@utility card { @apply dark:(underline p-8); }",
		);
		expect(collapse(compileClasses(["card"], theme).css)).toBe(
			`.card { :where(html[data-appearance="dark"]) & { ${P8_UNDERLINE} } @media (prefers-color-scheme: dark) { :where(html:not([data-appearance="light"])) & { ${P8_UNDERLINE} } } }`,
		);
	});

	it("does not make a variant-applied property the utility's own to ri()", () => {
		const compiler = createCompiler();
		compiler.compile(
			["btn-hover", "bg-white"],
			scalesTheme(
				"@color { brand: oklch(0.5 0.1 250); }\n@utility btn-hover { @apply hover:bg-brand; }",
			),
		);
		expect(compiler.createRi()("bg-white btn-hover")).toBe("bg-white btn-hover");
	});
});

describe("the font weights an @apply lists", () => {
	// Local faces only: no provider metadata fetch, so the weights under test
	// are exactly what the CSS states.
	const FONTS =
		'@font {\n\tsans { family: "Inter"; face { src: url("/inter.woff2"); weight: 300 900; } }\n\tmono { family: "Fira Code"; face { src: url("/fira.woff2"); weight: 400,700; } }\n}\n';

	/** The RI-1504 lines a build of `body` under the fixture fonts reports. */
	const weightWarnings = async (body: string) =>
		(await applyEntry(FONTS + body)).warnings.filter((w) => w.startsWith("[RI-1504]"));

	it("are reported when the applied family cannot render the applied weight", async () => {
		expect(await weightWarnings(".a { @apply font-mono font-550; }")).toEqual([
			expect.stringContaining("Fira Code doesn't provide weight 550"),
		]);
	});

	it("are not reported when the applied family can", async () => {
		expect(await weightWarnings(".b { @apply font-sans font-550; }")).toEqual([]);
		expect(await weightWarnings(".c { @apply font-mono font-700; }")).toEqual([]);
	});

	it("are reported once, as the union warning, for a weight no font has", async () => {
		expect(await weightWarnings(".d { @apply font-mono font-200; }")).toEqual([
			expect.stringContaining("no loaded font provides weight 200"),
		]);
	});

	it("are reported by a compile that runs no PostCSS pass, in the same words", async () => {
		// `compileProject` checks a stylesheet's own `@apply` through the same step
		// the PostCSS pass expands it with (cascade/apply.ts), statement by
		// statement, so the per-family check runs there too.
		const compiled = await compileStylesheet(`${FONTS}.a { @apply font-mono font-550; }`);
		expect(compiled.codes).toEqual(["RI-1504"]);
		expect(await weightWarnings(".a { @apply font-mono font-550; }")).toEqual(
			compiled.warnings.map((message) => expect.stringContaining(message)),
		);
	});

	it("are checked inside a custom utility's body", async () => {
		expect(
			await weightWarnings("@utility code { @apply font-mono font-550; }\n.e { @apply code; }"),
		).toContainEqual(expect.stringContaining("Fira Code doesn't provide weight 550"));
	});

	it("are still emitted when reported", async () => {
		expect(
			ruleBody((await applyEntry(`${FONTS}.f { @apply font-mono font-550; }`)).css, ".f"),
		).toContain("font-weight: 550");
	});
});
