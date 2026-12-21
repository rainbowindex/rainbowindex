/**
 * A class means the same thing wherever it is written: in markup, in a
 * stylesheet's `@apply`, and in the `@apply` of a custom `@utility` body. Each
 * surface prints its own shape — a rule of its own, declarations in the rule
 * that applied it and rules beside it, blocks nested in the utility's rule — so
 * the outputs are compared once CSS nesting is resolved: every declaration, the
 * selector it applies under (the class's own element written `&`) and the
 * at-rules around it, in order. Each surface reports what it cuts in the same
 * words, where it cuts it.
 */

import { describe, expect, it } from "vitest";
import { applyTo } from "../helpers/engine/apply.js";
import { collapse, readRules, ruleBody, ruleShapes } from "../helpers/engine/compiled-css.js";
import { messagesOf } from "../helpers/kit/diagnostics.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { themeOf } from "../helpers/engine/theme.js";
import {
	applyChain,
	applyDepthLimit,
	applyEntryText,
	BODY_SURFACES,
	CYCLE,
	circularApply,
	HOLLOW_CYCLE,
	inMarkup,
	markupRuleBody,
	markupValue,
	unknownInApply,
	type Written,
} from "./kit.js";

/** A breakpoint, and a custom utility that nests a block, and an at-rule in that. */
const THEME = `@breakpoint { md: 48rem; }
@utility panel { color: red; &:hover { color: blue; @media (min-width: 1px) { color: green; } } }`;

/** `cls` written on every surface under {@link THEME}: in markup, and applied by each body surface. */
const EVERY_SURFACE: readonly (readonly [string, (cls: string) => Written])[] = [
	["markup", (cls) => inMarkup(cls, THEME)],
	...BODY_SURFACES.map(
		([name, surface]) => [name, (cls: string) => surface(`@apply ${cls};`, THEME)] as const,
	),
];

describe("a class compiles to the same declarations and nesting on every surface", () => {
	const classes = [
		// plain, and a custom utility with nested blocks
		"p-4",
		"panel",
		// variants
		"hover:p-4",
		"md:p-4",
		"md:hover:bg-[red]",
		"*:p-4",
		"hover:panel",
		// starting-style, on a plain utility, a nested-block one and a child-selector one
		"starting:opacity-0",
		"starting:panel",
		"starting:space-x-4",
		// the built-ins that declare under a child selector
		"space-x-4",
		"divide-y",
		"hover:divide-y",
		"md:space-x-4",
		"placeholder-[red]",
		// an arbitrary property, the physical infix, `!`
		"[color:red]",
		"[--brand:oklch(0.6_0.2_250)]",
		"pl-physical-4",
		"md:mx-physical-2",
		"p-4!",
		"hover:panel!",
	];

	it.each(classes)("%s", (cls) => {
		const [[, markup], ...applied] = EVERY_SURFACE;
		const expected = markup(cls).placed;
		expect(expected.length, cls).toBeGreaterThan(0);
		for (const [name, surface] of applied) {
			expect(surface(cls).placed, `${cls} in ${name}`).toEqual(expected);
		}
	});
});

describe("starting: holds a class's nested blocks on every surface", () => {
	// `panel` nests `&:hover` and an `@media` under it. Under `starting:` those
	// are part of the style the element starts from, as its own declarations
	// are; a stylesheet `@apply` left them outside `@starting-style`.
	it.each(EVERY_SURFACE)("in %s", (_, surface) => {
		const { placed } = surface("starting:panel");
		expect(placed.map((p) => p.declaration)).toEqual(["color: red", "color: blue", "color: green"]);
		for (const p of placed) expect(p.wrappers[0], p.declaration).toBe("@starting-style");
		expect(placed.map((p) => p.selector)).toEqual(["&", "&:hover", "&:hover"]);
	});
});

describe("an arbitrary property and -physical- resolve in a custom @utility's @apply as in markup", () => {
	// A body's classes went through a resolution entry of their own that read
	// neither: `[color:red]` dropped with RI-1005, and `pl-physical-4` kept the
	// logical property every other surface writes as `padding-left`.
	it.each(EVERY_SURFACE)("in %s", (_, surface) => {
		const arbitrary = surface("[color:red]");
		expect(arbitrary.placed).toEqual([{ wrappers: [], selector: "&", declaration: "color: red" }]);
		expect(arbitrary.codes).toEqual([]);

		// The physical property, at the value the logical `pl-4` writes.
		const physical = surface("pl-physical-4");
		expect(physical.placed).toEqual([
			{ wrappers: [], selector: "&", declaration: `padding-left: ${markupValue("pl-4")}` },
		]);
	});
});

describe("@apply — a group root re-anchors the bare group only", () => {
	it("leaves a named group to the ancestor that carries its name", () => {
		// `group-hover/item:` tests an ancestor carrying `group/item`; the rule
		// declaring `@apply group` is not that. Read off the selector text, the
		// name was taken for part of the state: `.card\/item:hover .title`.
		const { css } = applyTo(
			".card { @apply group; .title { @apply group-hover:underline group-hover/item:italic; } }",
		);
		expect(ruleBody(css, ".card:hover .title")).toBe(markupRuleBody("underline"));
		expect(ruleBody(css, ".group\\/item:hover .card .title")).toBe(markupRuleBody("italic"));
		expect(readRules(css).filter(({ selector }) => selector.includes(".card\\/item"))).toEqual([]);
	});

	it("keys a variant rule on everything its wrapper emits, the appearance branch included", () => {
		// `dark:` under the appearance strategy emits a second rule, in the media
		// world. A `@custom` spelling its first rule's selector used to share its
		// bucket — the key left the second branch out — so whichever came first
		// decided whether `dark:p-2` had a media rule at all.
		const { css } = applyTo(
			".x { @apply mydark:m-2 dark:p-2; }",
			themeOf(
				'@color dark { variant: appearance; }\n@custom mydark (:where(html[data-appearance="dark"]) &);',
			),
		);
		expect(ruleShapes(css)).toContainEqual({
			wrappers: ["@media (prefers-color-scheme: dark)"],
			selector: ':where(html:not([data-appearance="light"])) .x',
			declarations: [markupRuleBody("p-2")],
		});
	});
});

describe("@utility — a cut in the @apply graph is reported where it is cut", () => {
	/** A chain past the depth limit, cut at `u5`. */
	const CHAIN = applyChain(7);

	it("reports a cycle for a class used in markup", () => {
		// The engine walks the graph for a class in markup as the PostCSS
		// `@apply` pass does for a stylesheet, so a cyclic `@utility` in a class
		// attribute is reported, and still applies what resolved: its own
		// declaration, the other's, and the one the cut `one` resolves to.
		const result = compileClasses(["one"], themeOf(CYCLE));
		expect(messagesOf(result)).toContain(circularApply("one"));
		expect(ruleBody(result.css, ".one")).toBe("color: red; color: blue; color: red;");
	});

	it("reports it once through a stylesheet @apply", () => {
		expect(applyTo(".x { @apply one; }", themeOf(CYCLE)).warnings).toEqual([circularApply("one")]);
	});

	it("reports the depth limit on the utility past it", () => {
		const result = compileClasses(["u0"], themeOf(CHAIN));
		expect(messagesOf(result)).toContain(applyDepthLimit("u5"));
	});

	// The class a cut skipped is defined: it resolves to its own declarations,
	// or to none, and is never reported as an unknown utility (`"one" in
	// @utility "two"`, or `"u5" in @utility "u4"` past the depth limit).
	it("says a cut once, and never calls the class it cut unknown", () => {
		expect(messagesOf(compileClasses(["one"], themeOf(CYCLE)))).toEqual([circularApply("one")]);
		expect(messagesOf(compileClasses(["u0"], themeOf(CHAIN)))).toEqual([applyDepthLimit("u5")]);
	});

	// A class whose whole graph is the cycle declares nothing: the cut is said
	// once, where it is cut, and the class emits no rule — not an empty one in
	// markup, and no "Unknown utility" beside the cut anywhere.
	describe("a class whose whole @apply graph is a cycle", () => {
		const cut = circularApply("a");

		it("compiles to no rule in markup", () => {
			const result = compileClasses(["a", "hover:a"], themeOf(HOLLOW_CYCLE));
			expect(result.rules).toEqual([]);
			expect(messagesOf(result)).toEqual([cut]);
		});

		it("applies nothing through a stylesheet @apply, on the pass and the text path", async () => {
			const { css, warnings } = applyTo(".x { @apply a p-2; }", themeOf(HOLLOW_CYCLE));
			expect(warnings).toEqual([cut]);
			expect(ruleShapes(css)).toEqual([
				{ wrappers: [], selector: ".x", declarations: [markupRuleBody("p-2")] },
			]);
			// The text path compiles what a stylesheet applies, for its tokens.
			const text = await applyEntryText(`${HOLLOW_CYCLE}\n.x { @apply a; }`);
			expect(messagesOf(text)).toEqual([cut]);
			expect(readRules(text.css).filter(({ selector }) => selector === ".a")).toEqual([]);
		});

		it("adds nothing to a @utility that applies it", () => {
			const theme = themeOf(
				`${HOLLOW_CYCLE}\n@utility c { @apply a; }\n@utility d { @apply a; color: red; }`,
			);
			const result = compileClasses(["c", "d"], theme);
			expect(result.rules.map((rule) => collapse(rule.css))).toEqual([".d { color: red }"]);
			expect(messagesOf(result)).toEqual([cut]);
		});

		it("still reports an unknown variant written on it", () => {
			const result = compileClasses(["nosuch:a"], themeOf(HOLLOW_CYCLE));
			expect(result.rules).toEqual([]);
			expect(messagesOf(result)).toEqual([
				cut,
				expect.stringContaining('Unknown variant "nosuch"'),
			]);
		});
	});

	it("lets the built-in a cut body shadows stand, and calls nothing unknown", () => {
		// `p-4`'s body applies `q`, which applies `p-4` again: the inner `p-4` is
		// cut, and the built-in it shadows answers for it.
		const theme = themeOf("@utility p-4 { @apply q; }\n@utility q { @apply p-4; }");
		for (const cls of ["p-4", "q"]) {
			const result = compileClasses([cls], theme);
			expect(messagesOf(result), cls).toEqual([circularApply(cls)]);
			expect(ruleBody(result.css, `.${cls}`), cls).toBe(markupRuleBody("p-4"));
		}
	});

	it("reports a class whose utility and variant are both unknown for its utility, as the other surfaces do", () => {
		const css = "@utility typo { @apply hovr:zzz p-1; }";
		const result = compileClasses(["typo"], themeOf(css));
		expect(messagesOf(result)).toEqual([unknownInApply("hovr:zzz", "typo")]);
	});
});
