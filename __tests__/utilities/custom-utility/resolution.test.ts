/**
 * What a custom utility emits for a class: its body's declarations, the classes
 * it applies, its nested blocks, a functional root's value and a `/modifier` —
 * and that `@apply` in a stylesheet writes what the class emits.
 *
 * `processApply` resolves an applied class through the same resolver as markup
 * (integrations/postcss/apply.ts), so the `@apply` cases here check the one
 * resolution plus the serializer that writes it into a rule.
 */

import type { AtRule, Declaration, Rule } from "postcss";
import { describe, expect, it } from "vitest";
import { createClassInspector } from "../../../src/engine/inspector.js";
import type { CSSDeclaration } from "../../../src/utilities/result.js";
import { applyTo } from "../../helpers/apply.js";
import { withCode } from "../../helpers/diagnostics.js";
import { runPostcss } from "../../helpers/postcss.js";
import { resolveClass } from "../../helpers/resolve.js";
import { compileClasses, ruleText } from "../../helpers/rules.js";
import { BACKDROP_CHAIN, BOX_SHADOW, radius } from "../../helpers/emitted.js";
import { compileStylesheet } from "../../helpers/stylesheet.js";
import { ACTIVATE, testProject } from "../../helpers/test-project.js";
import { themeOf } from "../../helpers/theme.js";
import { SHEETS, sheetTheme } from "./sheets.js";

/** The declarations written directly in `rule`, in order. */
function declarationsIn(rule: Rule | AtRule): CSSDeclaration[] {
	return (rule.nodes ?? [])
		.filter((node): node is Declaration => node.type === "decl")
		.map((node) => ({ property: node.prop, value: node.value }));
}

const decl = (property: string, value: string): CSSDeclaration => ({ property, value });

const ROUNDED_4 = decl("border-radius", radius("4"));

describe("a custom utility's body", () => {
	// Each body resolves to its statements in source order — an applied class
	// expands where it was written — and `@apply` of the class writes exactly
	// those declarations, once each, into the rule that applies it.
	it.each([
		[
			"declarations as written",
			"@utility card { background: red; padding: 1rem; }",
			"card",
			[decl("background", "red"), decl("padding", "1rem")],
		],
		[
			"an @apply list",
			"@utility pg-mg { @apply px-8 py-7; }",
			"pg-mg",
			[
				decl("padding-inline", "calc(8 * var(--spacing))"),
				decl("padding-block", "calc(7 * var(--spacing))"),
			],
		],
		[
			"@apply before a declaration",
			"@utility card { @apply rounded-4; background: white; }",
			"card",
			[ROUNDED_4, decl("background", "white")],
		],
		[
			"an @apply list of several classes before a declaration",
			"@utility card { @apply rounded-4 shadow-none; background: white; }",
			"card",
			[
				ROUNDED_4,
				decl("--ri-shadow", "0 0 #0000"),
				decl("box-shadow", BOX_SHADOW),
				decl("background", "white"),
			],
		],
		[
			"an @a alias",
			"@blur { lg: 16px; }\n@utility glass { @a backdrop-blur-lg; }",
			"glass",
			[decl("--ri-backdrop-blur", "blur(16px)"), decl("backdrop-filter", BACKDROP_CHAIN)],
		],
		// The applied class is the built-in the utility is named after: no cycle.
		[
			"an @a of the built-in it shadows",
			"@utility min-h { @a min-h-[calc(var(--ri-vh)_-_env(safe-area-inset-top))]; }",
			"min-h",
			[decl("min-height", "calc(var(--ri-vh) - env(safe-area-inset-top))")],
		],
		[
			"a `;` inside a quoted string",
			'@utility deco { content: "a;b"; color: red; }',
			"deco",
			[decl("content", '"a;b"'), decl("color", "red")],
		],
	])("resolves %s, and @apply writes the same", (_label, css, cls, declarations) => {
		const theme = themeOf(css);
		const resolved = resolveClass(cls, theme);
		expect(resolved.codes).toEqual([]);
		expect(resolved.declarations).toEqual(declarations);
		const applied = applyTo(`.x { @apply ${cls}; }`, theme);
		expect(applied.codes).toEqual([]);
		expect(declarationsIn(applied.root.first as Rule)).toEqual(declarations);
	});

	it("emits its nested blocks under their selectors, not on the element", () => {
		const resolved = resolveClass(
			"card",
			themeOf("@utility card { color: red; &:hover { color: blue; } }"),
		);
		expect(resolved.declarations).toEqual([decl("color", "red")]);
		expect(resolved.result?.nested).toEqual([
			{ selector: "&:hover", declarations: [decl("color", "blue")], nested: [] },
		]);
	});

	it("drops a nested block that resolves to nothing, and reports the class it could not apply", () => {
		const resolved = resolveClass(
			"xx",
			themeOf("@utility xx { color: red; &:hover { @apply no-such-utility-zz; } }"),
		);
		expect(resolved.declarations).toEqual([decl("color", "red")]);
		expect(resolved.result?.nested).toEqual([]);
		expect(resolved.codes).toEqual(["RI-1005"]);
	});
});

describe("a cycle of @apply between custom utilities", () => {
	const CYCLE = "@utility a { @apply b; } @utility b { @apply a; }";
	const CIRCULAR = expect.stringContaining('Circular @apply in @utility "a"');

	it("declares nothing, and reports the cycle where it is cut, once", () => {
		// `a` and `b`, emptied by the cut, are defined: neither is called unknown.
		const resolved = resolveClass("a", themeOf(CYCLE));
		expect(resolved.result).toEqual({ declarations: [], nested: [] });
		expect(resolved.warnings).toEqual([CIRCULAR]);
	});

	it("leaves the applying rule empty in a stylesheet, and reports the cycle alone", () => {
		// `a` is defined and declares nothing: it is not called unknown.
		const applied = applyTo(".x { @apply a; }", themeOf(CYCLE));
		expect(declarationsIn(applied.root.first as Rule)).toEqual([]);
		expect(applied.warnings).toEqual([CIRCULAR]);
	});

	it("is cut inside nested blocks too, keeping what each level declares", () => {
		const resolved = resolveClass(
			"aa",
			themeOf(
				"@utility aa { color: red; &:hover { @apply bb; } } @utility bb { color: blue; &:focus { @apply aa; } }",
			),
		);
		expect(resolved.declarations).toEqual([decl("color", "red")]);
		expect(resolved.result?.nested?.[0]).toMatchObject({
			selector: "&:hover",
			declarations: [decl("color", "blue")],
		});
		expect(new Set(resolved.codes)).toEqual(new Set(["RI-1005"]));
	});
});

describe("a custom utility with nested rules", () => {
	const FOCUS = `@utility route-focus-inner {
		@a outline-none;
		&:focus-visible {
			[data-slot="inner"] {
				@a ring-2;
			}
		}
	}`;
	const focusTheme = themeOf(FOCUS);
	const RING = ["--ri-ring-shadow", "box-shadow"];

	it("expands each block's @apply in that block, so a nested class never reaches the element", () => {
		const { order, result } = resolveClass("route-focus-inner", focusTheme);
		expect(order).toEqual(["--ri-outline-style", "outline-style"]);
		expect(result?.nested).toHaveLength(1);
		const [focus] = result?.nested ?? [];
		expect(focus.selector).toBe("&:focus-visible");
		expect(focus.declarations).toEqual([]);
		expect(focus.nested.map((inner) => inner.selector)).toEqual(['[data-slot="inner"]']);
		expect(focus.nested[0].declarations.map((d) => d.property)).toEqual(RING);
	});

	it("compiles the blocks as native CSS nesting inside the class's rule", () => {
		const rule = ruleText("route-focus-inner", focusTheme) ?? "";
		expect(rule).toContain("outline-style: none;");
		expect(rule).toContain("&:focus-visible {");
		expect(rule).toContain('[data-slot="inner"] {');
		expect(rule).toContain("box-shadow:");
		expect(rule.slice(0, rule.indexOf("&:focus-visible"))).not.toContain("box-shadow");
	});

	it("inlines the blocks into the rule that applies it", () => {
		const applied = applyTo(".btn { @apply route-focus-inner; }", focusTheme);
		expect(applied.codes).toEqual([]);
		const btn = applied.root.first as Rule;
		expect(declarationsIn(btn).map((d) => d.property)).toEqual([
			"--ri-outline-style",
			"outline-style",
		]);
		const focus = btn.nodes.find((node) => node.type === "rule") as Rule;
		expect(focus.selector).toBe("&:focus-visible");
		const inner = focus.first as Rule;
		expect(inner.selector).toBe('[data-slot="inner"]');
		expect(declarationsIn(inner).map((d) => d.property)).toEqual(RING);
	});

	it("nests the blocks inside the variant's rule when the applied class carries a variant", () => {
		const applied = applyTo(".btn { @apply hover:route-focus-inner; }", focusTheme);
		expect(applied.codes).toEqual([]);
		const hover = applied.root.nodes.find(
			(node) => node.type === "rule" && node.selector === ".btn:hover",
		) as Rule;
		expect(declarationsIn(hover).map((d) => d.property)).toEqual([
			"--ri-outline-style",
			"outline-style",
		]);
		const focus = hover.nodes.find((node) => node.type === "rule") as Rule;
		expect(focus.selector).toBe("&:focus-visible");
	});

	it("keeps a nested at-rule, compiled and applied", () => {
		const theme = themeOf(
			"@utility resp-pad { padding: 1rem; @media (min-width: 600px) { padding: 2rem; } }",
		);
		const rule = ruleText("resp-pad", theme);
		expect(rule).toContain("padding: 1rem;");
		expect(rule).toContain("@media (min-width: 600px) {");
		expect(rule).toContain("padding: 2rem;");

		const box = applyTo(".box { @apply resp-pad; }", theme).root.first as Rule;
		const media = box.nodes.find((node) => node.type === "atrule") as AtRule;
		expect(media.name).toBe("media");
		expect(media.params).toBe("(min-width: 600px)");
		expect(declarationsIn(media)).toEqual([decl("padding", "2rem")]);
	});

	it("keeps a :root token read only inside a nested block", async () => {
		const { css } = await compileStylesheet(
			"@color { brand: 0.5 200; }\n@utility hover-brand { color: black; &:hover { color: var(--color-brand-500); } }",
			["hover-brand"],
		);
		expect(css).toMatch(/--color-brand-500:\s*[^;]+;/);
	});
});

/**
 * An applied class keeps what it means in a class attribute: written with `!`
 * it is `!important`, and with a variant nothing resolves it is dropped with
 * RI-1004 — inside a `@utility` body as everywhere else.
 */
describe("a class a custom utility applies keeps its `!` and reports its variant", () => {
	const card = (body: string) => themeOf(`@utility card { ${body} }`);

	it("emits an applied `p-4!` as !important, and nothing else", () => {
		const { css } = compileClasses(["card"], card("@apply p-4! m-2 hover:m-4!;"));
		expect(css).toContain("padding: calc(4 * var(--spacing)) !important;");
		expect(css).toContain("margin: calc(2 * var(--spacing));");
		expect(css).toMatch(/&:hover \{\s*margin: calc\(4 \* var\(--spacing\)\) !important;/);
	});

	it("writes !important once, however many reasons a declaration has", () => {
		const { css } = compileClasses(["card!"], card("padding: 1rem !important; @apply m-2!;"));
		expect(css).toContain("padding: 1rem !important;");
		expect(css).toContain("margin: calc(2 * var(--spacing)) !important;");
		expect(css).not.toContain("!important !important");
	});

	it("keeps the `!` when a stylesheet applies the utility", () => {
		const { root } = applyTo(".box { @apply card; }", card("@apply p-4! m-2;"));
		const important: Record<string, boolean> = {};
		root.walkDecls((d) => {
			important[d.prop] = d.important === true;
		});
		expect(important).toEqual({ padding: true, margin: false });
	});

	it("reports an unknown variant with RI-1004, naming the utility, on both surfaces", () => {
		const expected = expect.stringContaining(
			'Unknown variant "bogus" in "bogus:p-4" in @apply in @utility "card".',
		);
		const theme = card("@apply bogus:p-4 m-2;");
		for (const surface of [
			compileClasses(["card"], theme),
			applyTo(".box { @apply card; }", theme),
		]) {
			expect(surface.codes).toEqual(["RI-1004"]);
			expect(withCode(surface, "RI-1004")).toEqual([expected]);
		}
	});
});

describe("a functional @utility name-*", () => {
	const DIRECTIVES = `
@utility glow-* { box-shadow: 0 0 var(--value) gold; }
@utility tab-size-* { tab-size: var(--value); }
@utility pad-* { padding: var(--value); &:hover { padding: var(--value); } }
@utility card { padding: 1rem; }
@utility card-* { padding: var(--value); }
`;
	const theme = themeOf(DIRECTIVES);

	it.each([
		["glow-4", "the suffix stands for var(--value)", { "box-shadow": "0 0 4 gold" }],
		["glow-[3px]", "a bracket carries an arbitrary value", { "box-shadow": "0 0 3px gold" }],
		["glow-[2px_4px]", "an underscore decodes to a space", { "box-shadow": "0 0 2px 4px gold" }],
		["tab-size-4", "a multi-segment root matches its own suffix", { "tab-size": "4" }],
		["tab-size-[2ch]", "a multi-segment root takes a bracket too", { "tab-size": "2ch" }],
		["card", "an exact static beats a functional match", { padding: "1rem" }],
		["card-4", "the root beside that static still answers", { padding: "4" }],
		["glow", "a bare root is no class", null],
		["-glow-4", "a negated class is no class", null],
	])("%s: %s", (cls, _rule, decls) => {
		expect(resolveClass(cls, theme).decls).toEqual(decls);
	});

	it("substitutes the suffix inside nested blocks", () => {
		const { decls, result } = resolveClass("pad-8", theme);
		expect(decls).toEqual({ padding: "8" });
		expect(result?.nested).toEqual([
			{ selector: "&:hover", declarations: [decl("padding", "8")], nested: [] },
		]);
	});

	it("answers through the longest defined root", () => {
		const nested = themeOf("@utility a-* { color: red; } @utility a-b-* { color: blue; }");
		expect(resolveClass("a-b-4", nested).decls).toEqual({ color: "blue" });
	});

	it("refuses a suffix that would break out of the declaration", () => {
		const breakout = themeOf("@utility x-* { color: var(--value); }");
		// No colon: with one, the class grammar would cut a variant off first.
		expect(resolveClass("x-red}a{color", breakout).result).toBeNull();
		expect(resolveClass("x-red;color", breakout).result).toBeNull();
		expect(resolveClass("x-red", breakout).decls).toEqual({ color: "red" });
	});

	it("is a class the inspector accepts", () => {
		expect(createClassInspector(theme).validate("glow-4")).toEqual({ ok: true });
	});

	it("compiles in markup and through @apply", async () => {
		const { css, codes } = await runPostcss(
			`${ACTIVATE}${DIRECTIVES}\n@source inline("glow-4");\n.x { @apply glow-8; }`,
			{ cwd: testProject({}), from: "x.css", sources: [] },
		);
		expect(css).toContain("0 0 4 gold");
		expect(css).toContain("0 0 8 gold");
		expect(codes).toEqual([]);
	});
});

describe("a custom utility beside the built-in family it is named in", () => {
	it("named like a built-in prefix, answers only its bare class", () => {
		const theme = themeOf("@utility min-h { min-height: 50vh; }");
		expect(resolveClass("min-h", theme).decls).toEqual({ "min-height": "50vh" });
		expect(resolveClass("min-h-4", theme).decls).toEqual({
			"min-height": "calc(4 * var(--spacing))",
		});
	});

	it("as a functional root, owns the family's values and none of its exact statics", () => {
		// The parser keeps a static whole, so a `root-<value>` match cannot reach one.
		const theme = sheetTheme(SHEETS.flexFamily);
		expect(resolveClass("flex-2", theme).decls).toEqual({ gap: "2" });
		expect(resolveClass("flex-row", theme).decls).toEqual({ "flex-direction": "row" });
		expect(resolveClass("flex-auto", theme).decls).toEqual({ flex: "auto" });
	});

	// A body that declares nothing at the root replaces nothing: `.p-4` keeps
	// its padding on every state, and the hover block is added under it, as
	// Tailwind emits for this stylesheet.
	it.each([
		[
			"@utility p-4 { &:hover { padding: 2rem; } }",
			"p-4",
			{ padding: "calc(4 * var(--spacing))" },
			[{ selector: "&:hover", declarations: [decl("padding", "2rem")], nested: [] }],
		],
		[
			"@utility block { &::before { content: 'x'; } }",
			"block",
			{ display: "block" },
			[{ selector: "&::before", declarations: [decl("content", "'x'")], nested: [] }],
		],
		[
			SHEETS.nestedOnlyFlexFamily,
			"flex-2",
			{ flex: "2" },
			[{ selector: "&:hover", declarations: [decl("gap", "2")], nested: [] }],
		],
	])(
		"with only nested rules (%s), adds them to the built-in rule for %s instead of erasing it",
		(css, cls, decls, nested) => {
			const resolved = resolveClass(cls, themeOf(css));
			expect(resolved.decls).toEqual(decls);
			expect(resolved.result?.nested).toEqual(nested);
		},
	);

	it.each([
		// The sign decides: `-inset-auto` has no built-in rule to stand under the block.
		[SHEETS.nestedOnlyInsetAuto, "-inset-auto", {}],
		[SHEETS.rootInsetAuto, "-inset-auto", { color: "red" }],
		// A functional root never answers a negated class: the built-in negative inset does.
		[SHEETS.insetFamily, "-inset-4", { inset: "calc(4 * var(--spacing) * -1)" }],
		// The exact static matches first, so its nested-only body stands over the built-in.
		[SHEETS.pFamilyBesideNestedP4, "p-4", { padding: "calc(4 * var(--spacing))" }],
		// `space-x-4` declares on the children, so nothing stands at the root.
		[SHEETS.nestedOnlySpaceX, "space-x-4", {}],
	])("under %s, %s sets %j at the root", (css, cls, decls) => {
		expect(resolveClass(cls, sheetTheme(css)).decls).toEqual(decls);
	});

	it("with only nested rules over a name no built-in answers, declares nothing at the root", () => {
		// `bg-noise` is a class of its own: falling through to the `bg` prefix would
		// make it a colour it never sets.
		const theme = themeOf(SHEETS.bgNoise);
		expect(resolveClass("bg-noise", theme).decls).toEqual({});
	});
});

describe("a /modifier on a custom utility is the alpha of its colour slots", () => {
	// The preset's `inset-shadow-*`, `text-shadow-*` and `drop-shadow-*` sizes
	// are ordinary `@utility` definitions, so `/alpha` reaches a custom body for
	// `text-shadow-lg/50` to mean anything. What a body accepts is decided by
	// what it reads, not by its name.
	const GLOW = "@utility glow { box-shadow: 0 0 8px var(--my-glow-color, #fff); }";
	/** A body reading one of the slots the engine multiplies, as the preset's `text-shadow-lg` does. */
	const HALO = "@utility halo { text-shadow: 0 1px 2px var(--ri-text-shadow-color, #fff); }";

	it("tints a family slot's baked colour and declares the family's alpha slot", () => {
		// The alpha slot beside the colour slot carries the alpha to the colour
		// class that writes the slot: `text-shadow-lg/50 text-shadow-red-500/40`
		// multiplies to 20%.
		expect(resolveClass("halo/40", themeOf(HALO)).declarations).toEqual([
			decl("--ri-text-shadow-alpha", "40%"),
			decl("text-shadow", "0 1px 2px var(--ri-text-shadow-color, oklab(from #fff l a b / 40%))"),
		]);
	});

	it("tints an author's own slot whole, so a class writing it is tinted too", () => {
		// Nothing multiplies a slot the engine does not know, so the alpha sits over
		// the whole `var()`: on the fallback alone, `glow/40 glow-green` would be
		// green at full opacity. No `--my-glow-alpha` either — nothing reads it.
		const theme = themeOf(`${GLOW} @utility glow-green { --my-glow-color: green; }`);
		expect(resolveClass("glow/40", theme).declarations).toEqual([
			decl("box-shadow", "0 0 8px oklab(from var(--my-glow-color, #fff) l a b / 40%)"),
		]);
	});

	it("reaches a nested block, declaring the alpha slot in the block that reads it", () => {
		// A slot read only under `&:hover` means the alpha only when hovered.
		const theme = themeOf(
			"@utility halo { text-shadow: 0 1px 2px var(--ri-text-shadow-color, #fff); &:hover { text-shadow: 0 1px 4px var(--ri-text-shadow-color, #fff); } }",
		);
		expect(resolveClass("halo/40", theme).result?.nested?.[0].declarations).toEqual([
			decl("--ri-text-shadow-alpha", "40%"),
			decl("text-shadow", "0 1px 4px var(--ri-text-shadow-color, oklab(from #fff l a b / 40%))"),
		]);
	});

	it("refuses a body with no colour slot, and a modifier that is no alpha", () => {
		// Emitting the body without the alpha is the silent wrong answer; emitting
		// nothing is the one a person sees.
		expect(resolveClass("card/40", themeOf("@utility card { padding: 1rem; }")).result).toBeNull();
		expect(resolveClass("glow/40x", themeOf(GLOW)).result).toBeNull();
	});

	it("leaves a slash inside a functional root's value alone", () => {
		// A ratio is a value with a slash in it, so the modifier is tried only
		// after a direct match fails.
		const theme = themeOf("@utility ratio-* { aspect-ratio: var(--value); }");
		expect(resolveClass("ratio-16/9", theme).decls).toEqual({ "aspect-ratio": "16/9" });
	});

	it("leaves a built-in modifier form to the built-in, for a name a project shadows", () => {
		// `text-lg/7` is a line height the `@utility text-lg` body has no reading
		// for, so the class falls through to the built-in rather than disappearing.
		const theme = sheetTheme("@utility text-lg { color: red; }\n@text { lg: 1.125rem, 1.5; }");
		expect(resolveClass("text-lg/7", theme).order).toEqual(["font-size", "line-height"]);
	});
});
