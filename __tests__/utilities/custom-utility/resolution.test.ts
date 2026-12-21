/**
 * What a custom utility emits for a class: its body's declarations, the classes
 * it applies, its nested blocks, a functional root's value and a `/modifier` —
 * and that `@apply` in a stylesheet writes what the class emits.
 *
 * `processApply` resolves an applied class through the same resolver as markup
 * (integrations/postcss/apply.ts), so the `@apply` cases here check the one
 * resolution plus the serializer that writes it into a rule. What a resolution
 * finds is reported to its caller, in the order it is found.
 */

import { describe, expect, it } from "vitest";
import { printDeclaration } from "../../../src/css/print.js";
import { createClassInspector } from "../../../src/engine/inspector.js";
import type { CSSDeclaration } from "../../../src/utilities/result.js";
import { applyTo } from "../../helpers/engine/apply.js";
import {
	type CSSInput,
	nestedAtRule,
	nestedRules,
	ownDeclarations,
	readRules,
	rootVariables,
	ruleShapes,
} from "../../helpers/engine/compiled-css.js";
import { withCode } from "../../helpers/kit/diagnostics.js";
import {
	BACKDROP_CHAIN,
	BOX_SHADOW,
	bakedAlpha,
	negativeSpacing,
	radius,
	spacing,
} from "../../helpers/fixtures/emitted.js";
import { runPostcss } from "../../helpers/engine/postcss.js";
import { type Emitted, resolveClass } from "../../helpers/engine/resolve.js";
import { emits } from "../../helpers/engine/emits.js";
import { compileClasses, compiledRuleText } from "../../helpers/engine/rules.js";
import { compileStylesheet } from "../../helpers/engine/stylesheet.js";
import { entry, testProject } from "../../helpers/fs/test-project.js";
import { readTheme, themeOf } from "../../helpers/engine/theme.js";
import { SHEETS, sheetTheme } from "./sheets.js";

/** A declaration of a nested block, as the resolver returns it. */
const decl = (property: string, value: string): CSSDeclaration => ({ property, value });

/** `declarations` as the printer writes each into a rule. */
const printed = (declarations: readonly Emitted[]): string[] =>
	declarations.map(([property, value]) => printDeclaration(property, value));

/** Each rule `css` holds, at any depth in document order: its selector, and the properties it sets itself. */
const outline = (css: CSSInput): [string, string[]][] =>
	readRules(css).map(({ selector, own }) => [selector, Object.keys(own)]);

describe("a custom utility's body", () => {
	// Each body resolves to its statements in source order — an applied class
	// expands where it was written — and `@apply` of the class writes exactly
	// those declarations, once each, into the rule that applies it.
	it.each<[string, string, string, Emitted[]]>([
		[
			"declarations as written",
			"@utility card { background: red; padding: 1rem; }",
			"card",
			[
				["background", "red"],
				["padding", "1rem"],
			],
		],
		[
			"an @apply list",
			"@utility pg-mg { @apply px-8 py-7; }",
			"pg-mg",
			[
				["padding-inline", spacing("8")],
				["padding-block", spacing("7")],
			],
		],
		[
			"@apply before a declaration",
			"@utility card { @apply rounded-4; background: white; }",
			"card",
			[
				["border-radius", radius("4")],
				["background", "white"],
			],
		],
		[
			"an @apply list of several classes before a declaration",
			"@utility card { @apply rounded-4 shadow-none; background: white; }",
			"card",
			[
				["border-radius", radius("4")],
				["--ri-shadow", "0 0 #0000"],
				["box-shadow", BOX_SHADOW],
				["background", "white"],
			],
		],
		[
			"an @a alias",
			"@blur { lg: 16px; }\n@utility glass { @a backdrop-blur-lg; }",
			"glass",
			[
				["--ri-backdrop-blur", "blur(16px)"],
				["backdrop-filter", BACKDROP_CHAIN],
			],
		],
		// The applied class is the built-in the utility is named after: no cycle.
		[
			"an @a of the built-in it shadows",
			"@utility min-h { @a min-h-[calc(var(--ri-vh)_-_env(safe-area-inset-top))]; }",
			"min-h",
			[["min-height", "calc(var(--ri-vh) - env(safe-area-inset-top))"]],
		],
		[
			"a `;` inside a quoted string",
			'@utility deco { content: "a;b"; color: red; }',
			"deco",
			[
				["content", '"a;b"'],
				["color", "red"],
			],
		],
	])("resolves %s, and @apply writes the same", (_label, css, cls, declarations) => {
		const theme = themeOf(css);
		const resolved = resolveClass(cls, theme);
		expect(resolved.codes).toEqual([]);
		expect(resolved.emitted).toEqual(declarations);
		const applied = applyTo(`.x { @apply ${cls}; }`, theme);
		expect(applied.codes).toEqual([]);
		expect(ruleShapes(applied.root)).toEqual([
			{ wrappers: [], selector: ".x", declarations: printed(declarations) },
		]);
	});

	it("emits its nested blocks under their selectors, not on the element", () => {
		const resolved = resolveClass(
			"card",
			themeOf("@utility card { color: red; &:hover { color: blue; } }"),
		);
		expect(resolved.emitted).toEqual([["color", "red"]]);
		expect(resolved.result?.nested).toEqual([
			{ selector: "&:hover", declarations: [decl("color", "blue")], nested: [] },
		]);
	});

	it("drops a nested block that resolves to nothing, and reports the class it could not apply", () => {
		const resolved = resolveClass(
			"xx",
			themeOf("@utility xx { color: red; &:hover { @apply no-such-utility-zz; } }"),
		);
		expect(resolved.emitted).toEqual([["color", "red"]]);
		expect(resolved.result?.nested).toEqual([]);
		expect(resolved.codes).toEqual(["RI-1005"]);
	});

	it("reports what its applied classes find, in the order they find it", () => {
		// A family's own finding (RI-1018, the dispatch's) and an unknown class
		// (RI-1005) reach the caller as the body applies them.
		const sheet = readTheme("@utility card { @apply p-full zzz; }");
		expect(sheet.codes).toEqual([]);
		expect(resolveClass("card", sheet.theme).codes).toEqual(["RI-1018", "RI-1005"]);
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
		expect(ruleShapes(applied.root)).toEqual([{ wrappers: [], selector: ".x", declarations: [] }]);
		expect(applied.warnings).toEqual([CIRCULAR]);
	});

	it("is cut inside nested blocks too, keeping what each level declares", () => {
		const resolved = resolveClass(
			"aa",
			themeOf(
				"@utility aa { color: red; &:hover { @apply bb; } } @utility bb { color: blue; &:focus { @apply aa; } }",
			),
		);
		expect(resolved.emitted).toEqual([["color", "red"]]);
		expect(resolved.result?.nested?.[0]).toMatchObject({
			selector: "&:hover",
			declarations: [decl("color", "blue")],
		});
		expect(new Set(resolved.codes)).toEqual(new Set(["RI-1005"]));
	});

	it("runs through one utility: a static and a functional root sharing a name are two", () => {
		// `@utility glow` and `@utility glow-*` are both named `glow`, and the one
		// applying the other is no cycle: the functional body expands whole.
		const resolved = resolveClass(
			"glow",
			themeOf(
				"@utility glow { @apply glow-2; } @utility glow-* { @apply p-1; box-shadow: 0 0 var(--value) red; }",
			),
		);
		expect(resolved.codes).toEqual([]);
		expect(resolved.emitted).toEqual([
			["padding", spacing("1")],
			["box-shadow", "0 0 2 red"],
		]);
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
	const OUTLINE = ["--ri-outline-style", "outline-style"];
	const RING = ["--ri-ring-shadow", "box-shadow"];

	it("expands each block's @apply in that block, so a nested class never reaches the element", () => {
		const { order, result } = resolveClass("route-focus-inner", focusTheme);
		expect(order).toEqual(OUTLINE);
		expect(result?.nested).toHaveLength(1);
		const [focus] = result?.nested ?? [];
		expect(focus.selector).toBe("&:focus-visible");
		expect(focus.declarations).toEqual([]);
		expect(focus.nested.map((inner) => inner.selector)).toEqual(['[data-slot="inner"]']);
		expect(focus.nested[0].declarations.map((d) => d.property)).toEqual(RING);
	});

	it("compiles the blocks as native CSS nesting inside the class's rule", () => {
		const css = compiledRuleText("route-focus-inner", focusTheme) ?? "";
		// The ring is declared in the innermost block alone, not before the nesting.
		expect(outline(css)).toEqual([
			[".route-focus-inner", OUTLINE],
			["&:focus-visible", []],
			['[data-slot="inner"]', RING],
		]);
		const [rule] = readRules(css);
		expect(rule.own["outline-style"]).toBe("none");
		const focus = nestedRules(rule.node).rule("&:focus-visible");
		expect(Object.keys(ownDeclarations(nestedRules(focus).rule('[data-slot="inner"]')))).toEqual(
			RING,
		);
	});

	it("inlines the blocks into the rule that applies it", () => {
		const applied = applyTo(".btn { @apply route-focus-inner; }", focusTheme);
		expect(applied.codes).toEqual([]);
		expect(outline(applied.root)).toEqual([
			[".btn", OUTLINE],
			["&:focus-visible", []],
			['[data-slot="inner"]', RING],
		]);
		const [btn] = readRules(applied.root);
		const focus = nestedRules(btn.node).rule("&:focus-visible");
		expect(nestedRules(focus).has('[data-slot="inner"]')).toBe(true);
	});

	it("nests the blocks inside the variant's rule when the applied class carries a variant", () => {
		const applied = applyTo(".btn { @apply hover:route-focus-inner; }", focusTheme);
		expect(applied.codes).toEqual([]);
		const hover = readRules(applied.root).find(({ selector }) => selector === ".btn:hover");
		if (hover === undefined) throw new Error(`no .btn:hover in ${applied.css}`);
		expect(Object.keys(hover.own)).toEqual(OUTLINE);
		expect(nestedRules(hover.node).has("&:focus-visible")).toBe(true);
	});

	it("keeps a nested at-rule, compiled and applied", () => {
		const theme = themeOf(
			"@utility resp-pad { padding: 1rem; @media (min-width: 600px) { padding: 2rem; } }",
		);
		for (const css of [
			compiledRuleText("resp-pad", theme) ?? "",
			applyTo(".box { @apply resp-pad; }", theme).root,
		]) {
			const [rule] = readRules(css);
			expect(rule.own).toEqual({ padding: "1rem" });
			const media = nestedAtRule(rule.node, "(min-width: 600px)");
			expect(media.name).toBe("media");
			expect(ownDeclarations(media)).toEqual({ padding: "2rem" });
		}
	});

	it("keeps a :root token read only inside a nested block", async () => {
		const { css } = await compileStylesheet(
			"@color { brand: 0.5 200; }\n@utility hover-brand { color: black; &:hover { color: var(--color-brand-500); } }",
			["hover-brand"],
		);
		expect(rootVariables(css)).toHaveProperty("--color-brand-500");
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
		expect(readRules(css).map(({ selector, declarations }) => [selector, declarations])).toEqual([
			[
				".card",
				[printDeclaration("margin", spacing("2")), printDeclaration("padding", spacing("4"), true)],
			],
			["&:hover", [printDeclaration("margin", spacing("4"), true)]],
		]);
	});

	it("writes !important once, however many reasons a declaration has", () => {
		const { css } = compileClasses(["card!"], card("padding: 1rem !important; @apply m-2!;"));
		expect(readRules(css).map(({ declarations }) => declarations)).toEqual([
			[printDeclaration("padding", "1rem", true), printDeclaration("margin", spacing("2"), true)],
		]);
	});

	it("keeps the `!` when a stylesheet applies the utility", () => {
		const { root } = applyTo(".box { @apply card; }", card("@apply p-4! m-2;"));
		expect(ruleShapes(root)).toEqual([
			{
				wrappers: [],
				selector: ".box",
				declarations: [
					printDeclaration("margin", spacing("2")),
					printDeclaration("padding", spacing("4"), true),
				],
			},
		]);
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

	emits(
		[
			// The suffix stands for var(--value).
			["glow-4", { "box-shadow": "0 0 4 gold" }],
			// A bracket carries an arbitrary value, and an underscore decodes to a space.
			["glow-[3px]", { "box-shadow": "0 0 3px gold" }],
			["glow-[2px_4px]", { "box-shadow": "0 0 2px 4px gold" }],
			// A multi-segment root matches its own suffix, and takes a bracket too.
			["tab-size-4", { "tab-size": "4" }],
			["tab-size-[2ch]", { "tab-size": "2ch" }],
			// An exact static beats a functional match, and the root beside it still answers.
			["card", { padding: "1rem" }],
			["card-4", { padding: "4" }],
			// A bare root is no class, and neither is a negated one.
			["glow", null],
			["-glow-4", null],
		],
		theme,
	);

	it("substitutes the suffix inside nested blocks", () => {
		const { emitted, result } = resolveClass("pad-8", theme);
		expect(emitted).toEqual([["padding", "8"]]);
		expect(result?.nested).toEqual([
			{ selector: "&:hover", declarations: [decl("padding", "8")], nested: [] },
		]);
	});

	describe("answers through the longest defined root", () => {
		emits(
			[["a-b-4", { color: "blue" }]],
			themeOf("@utility a-* { color: red; } @utility a-b-* { color: blue; }"),
		);
	});

	describe("refuses a suffix that would break out of the declaration", () => {
		// No colon: with one, the class grammar would cut a variant off first.
		emits(
			[
				["x-red}a{color", null],
				["x-red;color", null],
				["x-red", { color: "red" }],
			],
			themeOf("@utility x-* { color: var(--value); }"),
		);
	});

	it("is a class the inspector accepts", () => {
		expect(createClassInspector(theme).validate("glow-4")).toEqual({ ok: true });
	});

	it("compiles in markup and through @apply", async () => {
		const { css, codes } = await runPostcss(
			entry(`${DIRECTIVES}\n@source inline("glow-4");\n.x { @apply glow-8; }`),
			{ cwd: testProject({}), from: "x.css", sources: [] },
		);
		expect(readRules(css).map(({ own }) => own["box-shadow"])).toEqual(
			expect.arrayContaining(["0 0 4 gold", "0 0 8 gold"]),
		);
		expect(codes).toEqual([]);
	});
});

describe("a custom utility beside the built-in family it is named in", () => {
	describe("named like a built-in prefix, answers only its bare class", () => {
		emits(
			[
				["min-h", { "min-height": "50vh" }],
				["min-h-4", { "min-height": spacing("4") }],
			],
			themeOf("@utility min-h { min-height: 50vh; }"),
		);
	});

	describe("as a functional root, owns the family's values and none of its exact statics", () => {
		// The parser keeps a static whole, so a `root-<value>` match cannot reach one.
		emits(
			[
				["flex-2", { gap: "2" }],
				["flex-row", { "flex-direction": "row" }],
				["flex-auto", { flex: "auto" }],
			],
			sheetTheme(SHEETS.flexFamily),
		);
	});

	// A body that declares nothing at the root replaces nothing: `.p-4` keeps
	// its padding on every state, and the hover block is added under it, as
	// Tailwind emits for this stylesheet.
	it.each([
		[
			SHEETS.nestedOnlyP4,
			"p-4",
			[["padding", spacing("4")]],
			[{ selector: "&:hover", declarations: [decl("padding", "2rem")], nested: [] }],
		],
		[
			SHEETS.nestedOnlyBlock,
			"block",
			[["display", "block"]],
			[{ selector: "&::before", declarations: [decl("content", "'x'")], nested: [] }],
		],
		[
			SHEETS.nestedOnlyFlexFamily,
			"flex-2",
			[["flex", "2"]],
			[{ selector: "&:hover", declarations: [decl("gap", "2")], nested: [] }],
		],
	])(
		"with only nested rules (%s), adds them to the built-in rule for %s instead of erasing it",
		(css, cls, declarations, nested) => {
			const resolved = resolveClass(cls, themeOf(css));
			expect(resolved.emitted).toEqual(declarations);
			expect(resolved.result?.nested).toEqual(nested);
		},
	);

	it.each([
		// The sign decides: `-inset-auto` has no built-in rule to stand under the block.
		[SHEETS.nestedOnlyInsetAuto, "-inset-auto", []],
		[SHEETS.rootInsetAuto, "-inset-auto", [["color", "red"]]],
		// A functional root never answers a negated class: the built-in negative inset does.
		[SHEETS.insetFamily, "-inset-4", [["inset", negativeSpacing("4")]]],
		// The exact static matches first, so its nested-only body stands over the built-in.
		[SHEETS.pFamilyBesideNestedP4, "p-4", [["padding", spacing("4")]]],
		// `space-x-4` declares on the children, so nothing stands at the root.
		[SHEETS.nestedOnlySpaceX, "space-x-4", []],
	])("under %s, %s sets %j at the root", (css, cls, declarations) => {
		expect(resolveClass(cls, sheetTheme(css)).emitted).toEqual(declarations);
	});

	it("with only nested rules over a name no built-in answers, declares nothing at the root", () => {
		// `bg-noise` is a class of its own: falling through to the `bg` prefix would
		// make it a colour it never sets.
		expect(resolveClass("bg-noise", themeOf(SHEETS.bgNoise)).emitted).toEqual([]);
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

	describe("tints a family slot's baked colour and declares the family's alpha slot", () => {
		// The alpha slot beside the colour slot carries the alpha to the colour
		// class that writes the slot: `text-shadow-lg/50 text-shadow-red-500/40`
		// multiplies to 20%.
		emits(
			[
				[
					"halo/40",
					{
						"--ri-text-shadow-alpha": "40%",
						"text-shadow": `0 1px 2px ${bakedAlpha("#fff", "40%", "--ri-text-shadow-color")}`,
					},
				],
			],
			themeOf(HALO),
		);
	});

	describe("tints an author's own slot whole, so a class writing it is tinted too", () => {
		// Nothing multiplies a slot the engine does not know, so the alpha sits over
		// the whole `var()`: on the fallback alone, `glow/40 glow-green` would be
		// green at full opacity. No `--my-glow-alpha` either — nothing reads it.
		emits(
			[["glow/40", { "box-shadow": "0 0 8px oklab(from var(--my-glow-color, #fff) l a b / 40%)" }]],
			themeOf(`${GLOW} @utility glow-green { --my-glow-color: green; }`),
		);
	});

	it("reaches a nested block, declaring the alpha slot in the block that reads it", () => {
		// A slot read only under `&:hover` means the alpha only when hovered.
		const theme = themeOf(
			"@utility halo { text-shadow: 0 1px 2px var(--ri-text-shadow-color, #fff); &:hover { text-shadow: 0 1px 4px var(--ri-text-shadow-color, #fff); } }",
		);
		expect(resolveClass("halo/40", theme).result?.nested?.[0].declarations).toEqual([
			decl("--ri-text-shadow-alpha", "40%"),
			decl("text-shadow", `0 1px 4px ${bakedAlpha("#fff", "40%", "--ri-text-shadow-color")}`),
		]);
	});

	describe("refuses a body with no colour slot, and a modifier that is no alpha", () => {
		// Emitting the body without the alpha is the silent wrong answer; emitting
		// nothing is the one a person sees.
		emits([["card/40", null]], themeOf("@utility card { padding: 1rem; }"));
		emits([["glow/40x", null]], themeOf(GLOW));
	});

	describe("leaves a slash inside a functional root's value alone", () => {
		// A ratio is a value with a slash in it, so the modifier is tried only
		// after a direct match fails.
		emits(
			[["ratio-16/9", { "aspect-ratio": "16/9" }]],
			themeOf("@utility ratio-* { aspect-ratio: var(--value); }"),
		);
	});

	it("leaves a built-in modifier form to the built-in, for a name a project shadows", () => {
		// `text-lg/7` is a line height the `@utility text-lg` body has no reading
		// for, so the class falls through to the built-in rather than disappearing.
		const theme = sheetTheme("@utility text-lg { color: red; }\n@text { lg: 1.125rem, 1.5; }");
		expect(resolveClass("text-lg/7", theme).order).toEqual(["font-size", "line-height"]);
	});
});
