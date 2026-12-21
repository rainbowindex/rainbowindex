/**
 * A variant nested in another (cascade/variants/families.ts): `group-`,
 * `peer-`, `in-`, `has-` and `not-` compound any variant that is a state, so a
 * nested variant resolves as a variant in its own right; and the named groups,
 * the named width ranges and the brackets those prefixes take.
 */

import { describe, expect, it } from "vitest";
import { resolveVariant } from "../../src/cascade/variants.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { PSEUDO_ELEMENT_VARIANT_NAMES } from "../../src/vocabulary/pseudo-elements.js";
import {
	compileClasses,
	compiledRuleText,
	expectRefused,
	selectorOf,
} from "../helpers/engine/rules.js";
import { readTheme, shippedDefaults, themeOf } from "../helpers/engine/theme.js";
import { type Writes, writes } from "./writes.js";

const theme = shippedDefaults();

/**
 * A variant nested inside another resolves as a variant in its own right, so
 * `group-data-[state=open]:` is as good as `data-[state=open]:` on its own:
 * one grammar, not a second, smaller copy of part of it.
 */
const COMPOSED: readonly Writes[] = [
	// group-/peer- over an attribute, a boolean attribute, aria, and :has()
	["group-data-[state=open]:flex", ".group[data-state=open] .group-data-\\[state\\=open\\]\\:flex"],
	["group-data-open:flex", ".group[data-open] "],
	["group-aria-expanded:flex", '.group[aria-expanded="true"] '],
	["peer-data-[open]:flex", ".peer[data-open] ~ "],
	["peer-has-[:checked]:flex", ".peer:has(:checked) ~ "],
	["group-has-[:checked]:flex", ".group:has(:checked) "],
	// has-/not-/in- take a variant too, not only a bracket
	["has-checked:flex", ":has(:checked)"],
	["not-data-[open]:flex", ":not([data-open])"],
	["in-focus:flex", ":where(*:focus) "],
	// the bare positional shorthand
	["nth-3:flex", ":nth-child(3)"],
	["nth-of-type-2:flex", ":nth-of-type(2)"],
	// an at-rule condition negated, which no selector can express
	["not-supports-[display:grid]:flex", "@supports not (display:grid)"],
];

describe("variants that compose", () => {
	it.each([
		// A breakpoint is not a state an ancestor can be in.
		["group-sm:flex", "@breakpoint { sm: 40rem; }"],
		// `in-[.foo]` is a position in the tree: a second `&` spliced in.
		["group-in-[.foo]:flex", ""],
		// Under `appearance`, `dark:` is a selector, a media query and a second
		// branch, none of which can be pinned to an ancestor.
		["group-dark:flex", "@color dark { variant: appearance; }"],
	])("declines %s, an inner variant that is no state of the anchor", (cls, css) => {
		expectRefused(cls, ["RI-1004"], css);
	});

	it("terminates on absurd nesting instead of recursing forever", () => {
		expectRefused(`${"not-".repeat(12)}hover:flex`);
	});

	it("applies a stacked suffix variant to every branch of a comma-bearing custom variant", () => {
		// A stacked suffix lands on each branch, as `@apply` lands it.
		expect(selectorOf("hocus:hover:underline", "@custom hocus (&:hover, &:focus);")).toBe(
			".hocus\\:hover\\:underline:hover:hover, .hocus\\:hover\\:underline:focus:hover",
		);
	});
});

/**
 * Named groups let nested markup address the group it means: the name is read
 * from the right, outside brackets, and a malformed one is refused rather than
 * dropped.
 */
describe("named groups and peers", () => {
	it("anchors on the named class, not on any .group", () => {
		expect(compiledRuleText("group-hover/item:flex")).toContain(
			".group\\/item:hover .group-hover\\/item\\:flex",
		);
	});

	it("works for peers and composes with the inner grammar", () => {
		expect(compiledRuleText("peer-checked/sidebar:flex")).toContain(".peer\\/sidebar:checked ~ ");
		expect(compiledRuleText("group-data-[state=open]/item:flex")).toContain(
			".group\\/item[data-state=open] ",
		);
	});

	it("leaves an unnamed group alone", () => {
		expect(compiledRuleText("group-hover:flex")).toContain(".group:hover ");
	});

	it("refuses a malformed name rather than styling every group", () => {
		// Silently dropping the name would make this match any `.group`, which is
		// the one outcome worse than not compiling. The resolver refuses the
		// spelling before it reads a name, and the class is reported for it; it
		// is checked directly too — it is exported, and a caller that does its
		// own parsing would otherwise get the silent fallback.
		expectRefused("group-hover/:flex");
		expectRefused("group-hover/a b:flex");
		expect(resolveVariant("group-hover/bad name", theme)).toBeNull();
		expect(resolveVariant("group-hover/item", theme)).not.toBeNull();
	});

	it("does not split a slash inside an arbitrary value", () => {
		expect(compiledRuleText("group-data-[a/b]:flex")).toContain(".group[data-a/b] ");
		expect(compiledRuleText("group-[.a/b]:flex")).toContain(".group:is(.a/b) ");
	});

	it("takes the outer slash as the name and leaves an inner one alone", () => {
		expect(compiledRuleText("group-data-[a/b]/item:flex")).toContain(".group\\/item[data-a/b] ");
	});
});

/** `min-`/`max-` take a breakpoint by name as well as a bracketed length, as Tailwind does. */
const BREAKPOINTS = "@breakpoint { sm: 40rem; md: 48rem; }";

const WIDTH_RANGES: readonly Writes[] = [
	["max-sm:hidden", "@media (width < 40rem)"],
	["min-md:flex", "@media (width >= 48rem)"],
	["@max-md:flex", "@container (width < 48rem)"],
	["@min-md:flex", "@container (width >= 48rem)"],
	["@sidebar/max-md:flex", "@container sidebar (width < 48rem)"],
	["max-[600px]:hidden", "@media (width < 600px)"],
	["min-[600px]:flex", "@media (width >= 600px)"],
	// `sm:` keeps `min-width`, not `width >=`. Equivalent queries, but changing
	// it would churn every golden fixture for nothing.
	["sm:flex", "@media (min-width: 40rem)"],
];

describe("named breakpoint width ranges", () => {
	it("stacks with a plain breakpoint", () => {
		const out = compiledRuleText("sm:max-md:flex", BREAKPOINTS);
		expect(out).toContain("@media (min-width: 40rem)");
		expect(out).toContain("@media (width < 48rem)");
	});

	it("leaves a `max-` custom variant alone", () => {
		// Claiming the whole `max-` prefix would swallow a user's own variant.
		expect(
			compiledRuleText(
				"max-touch:flex",
				"@custom max-touch { @media (pointer: coarse) { @slot; } }",
			),
		).toContain("@media (pointer: coarse)");
	});

	it("refuses a breakpoint whose value could break out of the at-rule", () => {
		// The value is interpolated into `@media (...)` unescaped, and `@breakpoint`
		// itself accepts the entry, silently — so this guard is the only thing
		// between a crafted token file and a query that matches every print. All
		// three branches read it through the same helper, so all three are checked.
		const evil = themeOf("@breakpoint { evil: 40rem), print, (x; }");
		expect(Object.keys(evil.breakpoints)).toEqual(["evil"]);
		const { rules, codes } = compileClasses(
			["evil:flex", "max-evil:flex", "min-evil:flex", "@evil:flex"],
			evil,
		);
		expect(rules).toEqual([]);
		expect(codes).toEqual(["RI-1004", "RI-1004", "RI-1004", "RI-1004"]);
	});

	it("still refuses a name that is no breakpoint, and a bracketed container size", () => {
		expectRefused("max-nope:flex", ["RI-1004"], BREAKPOINTS);
		// An arbitrary container size is spelled `[@container(min-width:600px)]`;
		// docs/class-syntax.md says so, and accepting this would contradict it.
		expectRefused("@[600px]:flex", ["RI-1004"], BREAKPOINTS);
	});
});

/**
 * A variant's arbitrary value can hold a nested `]` — `has-[[data-x]]:` is the
 * canonical Tailwind spelling for "has a descendant with this attribute" — and
 * a `]` inside quotes is content, not the end of the bracket.
 */
const NESTED_BRACKETS: readonly Writes[] = [
	["has-[[data-x]]:flex", ":has([data-x])"],
	["peer-[[type=checkbox]]:flex", ".peer:is([type=checkbox]) ~ "],
	["in-[[data-panel]]:flex", ":where([data-panel]) "],
	["not-[[hidden]]:flex", ":not([hidden])"],
	["group-[[data-x]]/item:flex", ".group\\/item:is([data-x]) "],
	// A `]` inside quotes is content.
	['data-[x="]"]:flex', '[data-x="]"]'],
	// The flat forms.
	["group-[.a]:flex", ".group:is(.a) "],
	["data-[state=open]:flex", "[data-state=open]"],
];

describe("nested brackets in a variant's arbitrary value", () => {
	it("ends a bracket past a quote that never closes, and refuses the text as a selector", () => {
		// To the class grammar the quote is an ordinary character, so the bracket
		// closes at its `]`. CSS reads `'s]` as a string that runs to the end of
		// its line, taking the rule's `{` with it, so the text is no selector:
		// it was written as `[data-x=it's]`, and the stylesheet failed to parse.
		expect(parseUtility("data-[x=it's]:flex").variants).toEqual(["data-[x=it's]"]);
		expectRefused("data-[x=it's]:flex");
	});

	it("reads an unterminated bracket as an ordinary character, so its variant is reported", () => {
		// A bracket that never closes holds no colon: the class is the malformed
		// variant `has-[[data-x]` on `flex`, which nothing resolves.
		expect(parseUtility("has-[[data-x]:flex")).toMatchObject({
			variants: ["has-[[data-x]"],
			utility: "flex",
		});
		expectRefused("has-[[data-x]:flex");
	});
});

/**
 * A variant whose selector is a STATE OF THE ELEMENT compounds under every
 * relational prefix, even when it is written with a leading `&`: `open` is
 * `&:is([open], :popover-open, :open)`, the `&` there only because a state has
 * to sit after a subject. What stays uncompoundable is the shapes where the `&`
 * really is a position in the tree.
 */
describe("a state written with a leading &, compounded", () => {
	const STATES: Array<[string, string]> = [
		["open", ":is([open], :popover-open, :open)"],
		["inert", ":is([inert], [inert] *)"],
		["rtl", ':where(:dir(rtl), [dir="rtl"], [dir="rtl"] *)'],
		["ltr", ':where(:dir(ltr), [dir="ltr"], [dir="ltr"] *)'],
	];

	it.each(STATES)("group-%s anchors the state on the anchor", (name, state) => {
		expect(compiledRuleText(`group-${name}:p-1`)).toContain(`.group${state} `);
		expect(compiledRuleText(`peer-${name}:p-1`)).toContain(`.peer${state} ~ `);
		// And a named group carries its own name, as every other state does.
		expect(compiledRuleText(`group-${name}/card:p-1`)).toContain(`.group\\/card${state} `);
	});

	it.each(STATES)("every other relational prefix compounds %s too", (name, state) => {
		expect(compiledRuleText(`not-${name}:p-1`)).toContain(`:not(${state})`);
		expect(compiledRuleText(`has-${name}:p-1`)).toContain(`:has(${state})`);
		expect(compiledRuleText(`in-${name}:p-1`)).toContain(`:where(*${state}) `);
		expect(compiledRuleText(`group-has-${name}:p-1`)).toContain(`.group:has(${state}) `);
		expect(compiledRuleText(`peer-has-${name}:p-1`)).toContain(`.peer:has(${state}) ~ `);
	});

	it.each(["group-*:p-1", "peer-**:p-1", "not-*:p-1", "has-**:p-1", "has-*:flex", "in-*:flex"])(
		"refuses %s, whose & is the parent, not the subject of a state",
		(cls) => {
			// `*` is `:is(& > *)` and `**` is `:is(& *)`: pinning that `&` to an
			// ancestor means nothing. Tailwind compounds neither. The resolver
			// refuses the spelling, and the class reports it as an unknown variant.
			expect(resolveVariant(cls.slice(0, cls.indexOf(":")), theme)).toBeNull();
			expectRefused(cls);
		},
	);

	it("leaves a custom variant that is a selector LIST uncompoundable", () => {
		// `@custom hocus (&:hover, &:focus)` compounded by concatenation would be
		// `.group:hover, :focus &` — a second branch with no anchor in it at all.
		// The variant itself still works on its own, and one branch attached to
		// the subject does compound.
		const custom = "@custom hocus (&:hover, &:focus);\n@custom pressed (&:active);";
		expect(compiledRuleText("hocus:p-1", custom)).toContain(":hover");
		expectRefused("group-hocus:p-1", ["RI-1004"], custom);
		expect(compiledRuleText("group-pressed:p-1", custom)).toContain(".group:active ");
	});
});

/**
 * `&` inside a relational variant's bracket is the anchor — the `.group` or
 * `.peer` element the selector describes — and inside a bracket that wraps
 * (`:has()`, `:not()`, `:where()`) it is the subject that construct tests, the
 * universal selector. No bare `&` reaches the flat CSS either way.
 */
/** `&` substituted by the anchor. Every `&` is, not just the first. */
const ANCHORED: readonly Writes[] = [
	["group-[&.foo]:flex", ".group.foo .group-\\[\\&\\.foo\\]\\:flex"],
	["group-[&[href]]:flex", ".group[href] "],
	["peer-[&.foo]:flex", ".peer.foo ~ "],
	["group-[&.foo]/item:flex", ".group\\/item.foo "],
	["peer-[&[href]]:flex", ".peer[href] ~ "],
	["group-[&.a]/x:flex", ".group\\/x.a "],
	["group-[&.a:not(&.b)]:flex", ".group.a:not(.group.b) "],
];

/** A relational form with no `&`, left as it is. */
const AMPERSAND_FREE: readonly Writes[] = [
	["group-[.foo]:flex", ".group:is(.foo) "],
	["group-[[href]]:flex", ".group:is([href]) "],
	["in-[.foo]:flex", ":where(.foo) "],
];

const SUBJECTS: readonly Writes[] = [
	// The `&` is the subject the state is attached to, substituted by nothing
	// where the state composes onto the subject, by `*` where the bracket
	// describes an ancestor — which is what Tailwind 4.3.3 emits. `*.foo` and
	// `.foo` match the same elements; `.foo` is what CSS serializes.
	["has-[&.foo]:flex", ":has(.foo)"],
	["not-[&.foo]:flex", ":not(.foo)"],
	["in-[&.foo]:flex", ":where(.foo) "],
	// A combinator or a space around the `&` describes a descendant: inside a
	// bracket that wraps, the `&` is the universal selector.
	["has-[&_p]:flex", ":has(* p)"],
	["has-[&>div]:flex", ":has(* > div)"],
	["has-[.foo_&]:flex", ":has(.foo *)"],
	["not-[&_p]:flex", ":not(* p)"],
	["not-[&>div]:flex", ":not(* > div)"],
	["not-[.foo_&]:flex", ":not(.foo *)"],
	["group-has-[&_p]:flex", ".group:has(* p) "],
	["group-has-[&>div]:flex", ".group:has(* > div) "],
	["group-has-[.foo_&]:flex", ".group:has(.foo *) "],
	["peer-has-[&_p]:flex", ".peer:has(* p) ~ "],
	["peer-has-[&>div]:flex", ".peer:has(* > div) ~ "],
	["peer-has-[.foo_&]:flex", ".peer:has(.foo *) ~ "],
	// The `in-` forms put CSS's spacing round a combinator the substitution abuts.
	["in-[&>div]:flex", ":where(* > div) "],
	["in-[&_p]:flex", ":where(* p) "],
	["in-[.foo_&]:flex", ":where(.foo *) "],
	// `&` alone is the subject and nothing else.
	["has-[&]:flex", ":has(*)"],
	["not-[&]:flex", ":not(*)"],
	["has-[&_&]:flex", ":has(* *)"],
	["has-[&+p]:flex", ":has(* + p)"],
	["has-[&~p]:flex", ":has(* ~ p)"],
	["has-[.a>&]:flex", ":has(.a > *)"],
	// The universal is dropped where the part after it implies it, and the
	// combinator before it still gets its space.
	["has-[.a>&:hover]:flex", ":has(.a > :hover)"],
];

describe("& inside a relational variant", () => {
	it("leaves no bare & in the rule of a class that writes one, and the rule is still the class's", () => {
		// The escaped `\&` of the class name aside.
		const bare = [...ANCHORED, ...SUBJECTS]
			.map(([cls]) => [cls, compiledRuleText(cls) ?? ""] as const)
			.filter(
				([, text]) => text.replace(/\\&/g, "").includes("&") || !text.includes("display: flex"),
			)
			.map(([cls]) => cls);
		expect(bare).toEqual([]);
	});

	it("leaves the standalone arbitrary variant alone", () => {
		// There `&` really is the element being styled.
		expect(compiledRuleText("[&.foo]:flex")).toContain(".\\[\\&\\.foo\\]\\:flex.foo");
		expect(compiledRuleText("[&_p]:flex")).toContain(" p");
		expect(compiledRuleText("[&>*]:flex")).toContain(">*");
	});
});

// One test per row of every table above, and no class listed twice under one theme across them.
writes({
	"variants that compose": COMPOSED,
	"named breakpoint width ranges": { theme: BREAKPOINTS, rows: WIDTH_RANGES },
	"nested brackets in a variant's arbitrary value": NESTED_BRACKETS,
	"& inside a relational variant: anchors on the group, not the utility": ANCHORED,
	"& inside a relational variant: an &-free form, left as it is": AMPERSAND_FREE,
	"& inside a relational variant: the subject of the construct that wraps it": SUBJECTS,
});

describe("a compounding prefix", () => {
	it("stops at a bracket that does not survive sanitizing, whatever the prefix", () => {
		for (const variant of ["group-[;]", "peer-[{}]", "in-[;]", "has-[;]", "not-[{}]", "has-[(]"]) {
			expect(resolveVariant(variant, theme), variant).toBeNull();
		}
	});
});

/**
 * `:not(::before)`, `:has(::before)` and `.group::before .x` are selectors a
 * browser refuses, and `:where(::before)` and `:is(::before)` match nothing, so
 * each used to write a rule that did nothing and said nothing. Tailwind 4.3.3
 * refuses every spelling here.
 */
describe("a compounding prefix over a pseudo-element", () => {
	const PSEUDO_ELEMENTS = [
		"@custom pseudo (&::before);",
		"@custom bare (::before);",
		"@custom mixed (&:hover::before);",
	].join("\n");

	describe.each(["group-", "peer-", "in-", "has-", "not-"])("%s", (prefix) => {
		it.each(PSEUDO_ELEMENT_VARIANT_NAMES)("refuses the variant %s", (name) => {
			expectRefused(`${prefix}${name}:flex`);
		});

		it.each([
			"::before",
			"::details-content",
			"&::before",
			".x::before",
			"&::before_p",
			"::part(x)",
			"::-webkit-scrollbar",
			":not(::before)",
			":is(.a,::before)",
			"[&::before]",
		])("refuses the bracket [%s]", (selector) => {
			const variant = `${prefix}[${selector}]`;
			expect(resolveVariant(variant, theme), variant).toBeNull();
			expectRefused(`${variant}:flex`);
		});

		it.each(["pseudo", "bare", "mixed"])("refuses the @custom variant %s", (name) => {
			expectRefused(`${prefix}${name}:flex`, ["RI-1004"], PSEUDO_ELEMENTS);
		});

		it("reads a :: that is text as text", () => {
			expect(selectorOf(`${prefix}[[data-x='a::b']]:flex`)).toContain("[data-x='a::b']");
			expect(selectorOf(`${prefix}[.a\\:\\:b]:flex`)).toContain(".a\\:\\:b");
			expect(selectorOf(`${prefix}data-[x='a::b']:flex`)).toContain("[data-x='a::b']");
		});

		it("reads a :: in a data- value as the value, quoted or not", () => {
			expect(selectorOf(`${prefix}data-[x=a::b]:flex`)).toContain('[data-x="a::b"]');
		});

		it("leaves the single-colon spelling to the browser, as Tailwind does", () => {
			expect(selectorOf(`${prefix}[:before]:flex`)).toContain(":before");
		});

		it("leaves the name to a project's @custom", () => {
			const custom = `@custom ${prefix}before (&.mine);`;
			expect(readTheme(custom).codes).toEqual([]);
			expect(selectorOf(`${prefix}before:flex`, custom)).toContain(".mine");
		});

		it("still compounds the state, with the pseudo-element after it", () => {
			expect(selectorOf(`${prefix}hover:before:flex`)).toMatch(/::before/);
			expect(selectorOf(`before:${prefix}hover:flex`)).toMatch(/::before/);
		});
	});

	it.each(["group-before/item", "peer-after/item", "group-[::before]/item", "peer-[::after]/item"])(
		"refuses %s, whatever the marker's name",
		(variant) => {
			expectRefused(`${variant}:flex`);
		},
	);

	it.each([
		"group-has-before",
		"peer-has-before",
		"group-not-before",
		"peer-not-before",
		"not-has-before",
		"has-not-before",
		"in-has-before",
		"in-not-before",
		"not-not-before",
		"group-has-[::before]",
		"peer-not-[::before]",
		"not-has-[&::before]",
	])("refuses %s, nested a level down", (variant) => {
		expectRefused(`${variant}:flex`);
	});

	it("names the variant it refuses", () => {
		const { warnings } = compileClasses(["not-before:flex"], theme);
		expect(warnings[0]).toContain('Unknown variant "not-before"');
	});

	it("doesn't touch a pseudo-element outside a compound", () => {
		expect(selectorOf("before:flex")).toBe(".before\\:flex::before");
		expect(selectorOf("[&::before]:flex")).toBe(".\\[\\&\\:\\:before\\]\\:flex::before");
	});
});
