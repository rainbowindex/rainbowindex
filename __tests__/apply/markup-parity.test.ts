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

import postcss, { type ChildNode, type Container } from "postcss";
import { describe, expect, it } from "vitest";
import { escapeSelector } from "../../src/css/escape.js";
import { applyTo } from "../helpers/apply.js";
import { collapse } from "../helpers/compiled-css.js";
import { messagesOf } from "../helpers/diagnostics.js";
import { compileClasses } from "../helpers/rules.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { entry } from "../helpers/test-project.js";
import { themeOf } from "../helpers/theme.js";
import { applyDepthLimit, circularApply, markupBody, markupValue, unknownInApply } from "./kit.js";

const THEME = `@breakpoint { md: 48rem; }
@utility card { color: red; &:hover { color: blue; @media (min-width: 1px) { color: green; } } }`;

/**
 * The `@apply` pass over `stylesheet` against the theme `css` declares, every
 * run of whitespace one space. Not `collapse` (helpers/compiled-css.ts): that
 * also drops a block's last `;`, which a case below reads to tell a declaration
 * the pass wrote from one it merely kept.
 */
function applied(css: string, stylesheet: string): { css: string; warnings: readonly string[] } {
	const pass = applyTo(stylesheet, themeOf(css));
	return { css: pass.css.replace(/\s+/g, " "), warnings: pass.warnings };
}

/** One declaration as it applies: under which at-rules, on which selector. */
interface Applied {
	readonly at: readonly string[];
	readonly selector: string;
	readonly declaration: string;
}

/** `css` with its nesting resolved, `subject` — the class's own element — written `&`. */
function resolved(css: string, subject: string): Applied[] {
	const out: Applied[] = [];
	const visit = (node: Container, selector: string | null, at: readonly string[]): void => {
		for (const child of node.nodes as ChildNode[]) {
			if (child.type === "decl" && selector !== null) {
				out.push({
					at,
					selector: selector.replaceAll(subject, "&"),
					declaration: `${child.prop}: ${child.value}${child.important ? " !important" : ""}`,
				});
			} else if (child.type === "rule") {
				const own = child.selector;
				const full =
					selector === null
						? own
						: own.includes("&")
							? own.replaceAll("&", selector)
							: `${selector} ${own}`;
				visit(child, full, at);
			} else if (child.type === "atrule") {
				visit(child, selector, [...at, `@${child.name}${child.params ? ` ${child.params}` : ""}`]);
			}
		}
	};
	visit(postcss.parse(css), null, []);
	return out;
}

interface Surface {
	readonly applied: Applied[];
	readonly codes: readonly string[];
}

/** The class in a class list. */
function inMarkup(cls: string): Surface {
	const result = compileClasses([cls], themeOf(THEME));
	return { applied: resolved(result.css, `.${escapeSelector(cls)}`), codes: result.codes };
}

/** The class applied by a stylesheet rule. */
function inStylesheetApply(cls: string): Surface {
	const { css, codes } = applyTo(`.subject { @apply ${cls}; }`, themeOf(THEME));
	return { applied: resolved(css, ".subject"), codes };
}

/** The class applied by a custom utility's body, the utility written in markup. */
function inUtilityApply(cls: string): Surface {
	const result = compileClasses(["subject"], `${THEME}\n@utility subject { @apply ${cls}; }`);
	return { applied: resolved(result.css, ".subject"), codes: result.codes };
}

const SURFACES = [
	["a stylesheet @apply", inStylesheetApply],
	["a custom @utility's @apply", inUtilityApply],
] as const;

describe("a class compiles to the same declarations and nesting on every surface", () => {
	const classes = [
		// plain, and a custom utility with nested blocks
		"p-4",
		"card",
		// variants
		"hover:p-4",
		"md:p-4",
		"md:hover:bg-[red]",
		"*:p-4",
		"hover:card",
		// starting-style, on a plain utility, a nested-block one and a child-selector one
		"starting:opacity-0",
		"starting:card",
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
		"hover:card!",
	];

	it.each(classes)("%s", (cls) => {
		const markup = inMarkup(cls);
		expect(markup.applied.length, cls).toBeGreaterThan(0);
		for (const [name, surface] of SURFACES) {
			expect(surface(cls).applied, `${cls} in ${name}`).toEqual(markup.applied);
		}
	});
});

describe("starting: holds a class's nested blocks on every surface", () => {
	// `card` nests `&:hover` and an `@media` under it. Under `starting:` those
	// are part of the style the element starts from, as its own declarations
	// are; a stylesheet `@apply` left them outside `@starting-style`.
	const surfaces = [["markup", inMarkup], ...SURFACES] as const;

	it.each(surfaces)("in %s", (_, surface) => {
		const { applied } = surface("starting:card");
		expect(applied.map((a) => a.declaration)).toEqual([
			"color: red",
			"color: blue",
			"color: green",
		]);
		for (const a of applied) expect(a.at[0], a.declaration).toBe("@starting-style");
		expect(applied.map((a) => a.selector)).toEqual(["&", "&:hover", "&:hover"]);
	});
});

describe("an arbitrary property and -physical- resolve in a custom @utility's @apply as in markup", () => {
	// A body's classes went through a resolution entry of their own that read
	// neither: `[color:red]` dropped with RI-1005, and `pl-physical-4` kept the
	// logical property every other surface writes as `padding-left`.
	const surfaces = [["markup", inMarkup], ...SURFACES] as const;

	it.each(surfaces)("in %s", (_, surface) => {
		const arbitrary = surface("[color:red]");
		expect(arbitrary.applied).toEqual([{ at: [], selector: "&", declaration: "color: red" }]);
		expect(arbitrary.codes).toEqual([]);

		// The physical property, at the value the logical `pl-4` writes.
		const physical = surface("pl-physical-4");
		expect(physical.applied).toEqual([
			{ at: [], selector: "&", declaration: `padding-left: ${markupValue("pl-4")}` },
		]);
	});
});

describe("@apply — a group root re-anchors the bare group only", () => {
	it("leaves a named group to the ancestor that carries its name", () => {
		// `group-hover/item:` tests an ancestor carrying `group/item`; the rule
		// declaring `@apply group` is not that. Read off the selector text, the
		// name was taken for part of the state: `.card\/item:hover .title`.
		const { css } = applied(
			"",
			".card { @apply group; .title { @apply group-hover:underline group-hover/item:italic; } }",
		);
		expect(css).toContain(`.card:hover .title { ${markupBody("underline")} }`);
		expect(css).toContain(`.group\\/item:hover .card .title { ${markupBody("italic")} }`);
		expect(css).not.toContain(".card\\/item");
	});

	it("keys a variant rule on everything its wrapper emits, the appearance branch included", () => {
		// `dark:` under the appearance strategy emits a second rule, in the media
		// world. A `@custom` spelling its first rule's selector used to share its
		// bucket — the key left the second branch out — so whichever came first
		// decided whether `dark:p-2` had a media rule at all.
		const { css } = applied(
			'@color dark { variant: appearance; }\n@custom mydark (:where(html[data-appearance="dark"]) &);',
			".x { @apply mydark:m-2 dark:p-2; }",
		);
		expect(css).toMatch(
			/@media \(prefers-color-scheme: dark\) \{ :where\(html:not\(\[data-appearance="light"\]\)\) \.x \{ padding:/,
		);
	});
});

describe("@utility — a cut in the @apply graph is reported where it is cut", () => {
	const cyclic = "@utility loop-a { @apply loop-b p-2; }\n@utility loop-b { @apply loop-a m-2; }";

	it("reports a cycle for a class used in markup", () => {
		// The engine walks the graph for a class in markup as the PostCSS
		// `@apply` pass does for a stylesheet, so a cyclic `@utility` in a class
		// attribute is reported, and still applies what resolved.
		const result = compileClasses(["loop-a"], themeOf(cyclic));
		expect(messagesOf(result)).toContain(circularApply("loop-a"));
		expect(collapse(result.css)).toContain(markupBody("p-2"));
	});

	it("reports it once through a stylesheet @apply", () => {
		const { warnings } = applied(cyclic, ".x { @apply loop-a; }");
		expect(warnings.filter((w) => w === circularApply("loop-a"))).toHaveLength(1);
	});

	it("reports the depth limit on the utility past it", () => {
		const chain = Array.from({ length: 7 }, (_, i) => `@utility d${i} { @apply d${i + 1} m-1; }`);
		const result = compileClasses(["d0"], themeOf(chain.join("\n")));
		expect(messagesOf(result)).toContain(applyDepthLimit("d5"));
	});

	// The class a cut skipped is defined: it resolves to its own declarations,
	// or to none, and is never reported as an unknown utility (`"loop-a" in
	// @utility "loop-b"`, or `"d5" in @utility "d4"` past the depth limit).
	it("says a cut once, and never calls the class it cut unknown", () => {
		expect(messagesOf(compileClasses(["loop-a"], themeOf(cyclic)))).toEqual([
			circularApply("loop-a"),
		]);
		const chain = Array.from({ length: 7 }, (_, i) => `@utility d${i} { @apply d${i + 1} m-1; }`);
		expect(messagesOf(compileClasses(["d0"], themeOf(chain.join("\n"))))).toEqual([
			applyDepthLimit("d5"),
		]);
	});

	// A class whose whole graph is the cycle declares nothing: the cut is said
	// once, where it is cut, and the class emits no rule — not an empty one in
	// markup, and no "Unknown utility" beside the cut anywhere.
	describe("a class whose whole @apply graph is a cycle", () => {
		const loop = "@utility a { @apply b; }\n@utility b { @apply a; }";
		const cut = circularApply("a");

		it("compiles to no rule in markup", () => {
			const result = compileClasses(["a", "hover:a"], themeOf(loop));
			expect(result.rules).toEqual([]);
			expect(messagesOf(result)).toEqual([cut]);
		});

		it("applies nothing through a stylesheet @apply, on the pass and the text path", async () => {
			const { css, warnings } = applied(loop, ".x { @apply a p-2; }");
			expect(warnings).toEqual([cut]);
			expect(css).toBe(`.x { ${markupBody("p-2")}; }`);
			// The text path compiles what a stylesheet applies, for its tokens.
			const text = await compileStylesheet(entry(`${loop}\n.x { @apply a; }`));
			expect(messagesOf(text)).toEqual([cut]);
			expect(text.css).not.toContain(".a {");
		});

		it("adds nothing to a @utility that applies it", () => {
			const theme = themeOf(
				`${loop}\n@utility c { @apply a; }\n@utility d { @apply a; color: red; }`,
			);
			const result = compileClasses(["c", "d"], theme);
			expect(result.rules.map((rule) => collapse(rule.css))).toEqual([".d { color: red }"]);
			expect(messagesOf(result)).toEqual([cut]);
		});

		it("still reports an unknown variant written on it", () => {
			const result = compileClasses(["nosuch:a"], themeOf(loop));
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
			expect(collapse(result.css), cls).toContain(markupBody("p-4"));
		}
	});

	it("reports a class whose utility and variant are both unknown for its utility, as the other surfaces do", () => {
		const css = "@utility typo { @apply hovr:zzz p-1; }";
		const result = compileClasses(["typo"], themeOf(css));
		expect(messagesOf(result)).toEqual([unknownInApply("hovr:zzz", "typo")]);
	});
});
