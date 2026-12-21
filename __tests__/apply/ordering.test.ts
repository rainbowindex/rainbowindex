/**
 * The order `@apply` emits in. An applied class expands where it was written,
 * so a declaration after it overrides it; the classes of one `@apply` take the
 * order the same classes take as standalone rules (cascade/ordering.ts), never
 * the order they were listed in — letting the list decide made
 * `@apply md:p-8 sm:p-2` apply sm from sm up, md included.
 */

import { describe, expect, it } from "vitest";
import { applyTo } from "../helpers/engine/apply.js";
import { collapse, ruleBody } from "../helpers/engine/compiled-css.js";
import { expectInOrder } from "../helpers/kit/order.js";
import {
	applyEntry,
	BODY_SURFACES,
	markupBody,
	markupRuleBody,
	scalesTheme,
	utilityRule,
} from "./kit.js";

// What markup compiles the classes the tables below apply to, under the fixture scales.
const P2 = markupBody("p-2");
const P4 = markupBody("p-4");
const P8 = markupBody("p-8");
const UNDERLINE = markupBody("underline");
const STRIKE = markupBody("line-through");

/** `css` with its `@apply`s expanded against the fixture scales, whitespace collapsed. */
function expand(css: string): string {
	const { css: out, warnings } = applyTo(css, scalesTheme());
	expect(warnings).toEqual([]);
	return collapse(out);
}

describe("the rules one @apply emits", () => {
	it("put responsive rules narrowest first, whatever order they were listed in", () => {
		const written = expand(".card { @apply md:p-8 sm:p-2; }");
		expect(written).toBe(expand(".card { @apply sm:p-2 md:p-8; }"));
		expectInOrder(written, ["min-width: 40rem", "min-width: 48rem"]);
	});

	it("put state rules in variant weight order", () => {
		// hover (420) before focus (421): a focused, hovered card shows focus.
		const css = expand(".card { @apply focus:underline hover:no-underline; }");
		expectInOrder(css, [".card:hover", ".card:focus"]);
	});

	it("put width ranges in order of their length", () => {
		const css = expand(".card { @apply min-[1000px]:p-4 max-lg:p-1 min-[600px]:p-2 max-xl:p-8; }");
		expectInOrder(css, ["width < 80rem", "width < 64rem", "width >= 600px", "width >= 1000px"]);
	});

	it("put a stack after the shallower stack of the same tier", () => {
		const css = expand(".card { @apply focus:hover:no-underline focus:underline; }");
		expectInOrder(css, [".card:focus {", ".card:focus:hover"]);
	});

	it("put a multi-property utility before the narrower one it covers", () => {
		// `truncate` sets white-space among three properties. Keyed on its first
		// property, overflow, it would land after `whitespace-normal` and win.
		const css = expand(".card { @apply whitespace-normal truncate; }");
		expectInOrder(css, [markupBody("truncate"), markupBody("whitespace-normal")]);
	});

	// The via- stop's list of three stops has to be the last one the rule
	// declares, so its declarations close the rule's body.
	it.each([
		"from-background via-background/92 to-transparent",
		"to-transparent via-background/92 from-background",
		"via-background/92 from-background to-transparent",
	])("put a gradient's via- stop last, wherever it is listed: %s", async (classes) => {
		const background = "@color { background: oklch(0.978 0 0) / oklch(0.182 0 0); }";
		const { css, codes } = await applyEntry(
			`${background}\n.fade { @apply bg-linear-to-b ${classes}; }`,
		);
		expect(codes).toEqual([]);
		const via = markupRuleBody("via-background/92", scalesTheme(background));
		const body = ruleBody(css, ".fade");
		expect(body.length).toBeGreaterThan(via.length);
		expect(body.slice(-via.length)).toBe(via);
	});
});

describe("the `all` shorthand in an @apply", () => {
	// `all` resets every property, so it has to land before what it is listed
	// with, wherever it is listed, or it wipes those declarations out.
	it.each(["[all:unset] block w-full", "block w-full [all:unset]"])(
		"resets first and then applies the rest: %s",
		async (classes) => {
			const { css } = await applyEntry(`.x { @apply ${classes}; }`);
			expect(ruleBody(css, ".x")).toBe(markupRuleBody(["[all:unset]", "block", "w-full"]));
		},
	);

	it("resets first inside a nested rule", async () => {
		const { css } = await applyEntry(".x { iframe { @a [all:unset] block; } }");
		expect(ruleBody(css, "iframe")).toBe(markupRuleBody(["[all:unset]", "block"]));
	});
});

describe("the order of an @apply in an @utility body", () => {
	it.each([
		[
			"is overridden by a declaration after it",
			"@utility card { @apply p-4; padding-top: 0; }",
			`.card { ${P4}; padding-top: 0 }`,
		],
		[
			"overrides a declaration before it",
			"@utility card { padding-top: 0; @apply p-4; }",
			`.card { padding-top: 0; ${P4} }`,
		],
		[
			"keeps source order inside a nested block",
			"@utility card { &:hover { @apply p-4; padding-top: 0; } }",
			`.card { &:hover { ${P4}; padding-top: 0 } }`,
		],
		[
			"orders its classes as standalone rules, not as listed",
			"@utility card { @apply pt-8 p-4; }",
			`.card { ${markupBody(["p-4", "pt-8"])} }`,
		],
		[
			"nests an at-rule variant as an at-rule, in width order",
			"@utility card { @apply md:p-8 sm:p-2; }",
			`.card { @media (min-width: 40rem) { ${P2} } @media (min-width: 48rem) { ${P8} } }`,
		],
	])("%s", (_order, css, expected) => {
		expect(utilityRule("card", scalesTheme(css))).toBe(expected);
	});
});

// The rules a rule's several `@apply` lines emit, on both surfaces that emit
// them: a stylesheet rule, whose rules stand beside it, and a `@utility` body,
// whose blocks nest in it. Each line's rules come after the rules of the lines
// before it, in the order the lines are written, and within one line in cascade
// order. A stylesheet emitted each line's rules straight after the rule, so the
// later line's came first: `@a hover:…; @a active:…;` put `:active` before
// `:hover`, and the pointer's look won while pressed. A line's classes with no
// variant are the rule's own declarations, which no rule beside it follows; a
// rule the author nests stays where it is in a stylesheet, inside the rule and
// so before every rule beside it, and in a body comes after every block an
// `@apply` emits (theming.md, `@utility`).
describe("the rules several @apply lines of one rule emit", () => {
	it.each([
		[
			"one line with three variants, in cascade order",
			"@a active:line-through hover:underline focus:p-2;",
			`.card { } .card:hover { ${UNDERLINE} } .card:focus { ${P2} } .card:active { ${STRIKE} }`,
			`.card { &:hover { ${UNDERLINE} } &:focus { ${P2} } &:active { ${STRIKE} } }`,
		],
		[
			"two lines with different variants, in the order written",
			"@a hover:underline; @a active:line-through;",
			`.card { } .card:hover { ${UNDERLINE} } .card:active { ${STRIKE} }`,
			`.card { &:hover { ${UNDERLINE} } &:active { ${STRIKE} } }`,
		],
		[
			"two lines against cascade order, still in the order written",
			"@a active:line-through; @a hover:underline;",
			`.card { } .card:active { ${STRIKE} } .card:hover { ${UNDERLINE} }`,
			`.card { &:active { ${STRIKE} } &:hover { ${UNDERLINE} } }`,
		],
		[
			"one variant on two lines, as two rules",
			"@a hover:underline; @a hover:p-8;",
			`.card { } .card:hover { ${UNDERLINE} } .card:hover { ${P8} }`,
			`.card { &:hover { ${UNDERLINE} } &:hover { ${P8} } }`,
		],
		[
			"a width on one line and a state on the next",
			"@a md:p-8; @a hover:p-2;",
			`.card { } @media (min-width: 48rem) { .card { ${P8} } } .card:hover { ${P2} }`,
			`.card { @media (min-width: 48rem) { ${P8} } &:hover { ${P2} } }`,
		],
		[
			"three lines",
			"@a focus:p-2; @a active:line-through; @a hover:underline;",
			`.card { } .card:focus { ${P2} } .card:active { ${STRIKE} } .card:hover { ${UNDERLINE} }`,
			`.card { &:focus { ${P2} } &:active { ${STRIKE} } &:hover { ${UNDERLINE} } }`,
		],
		[
			"a variant line, then a plain line",
			"@a hover:underline; @a p-2;",
			`.card { ${P2} } .card:hover { ${UNDERLINE} }`,
			`.card { ${P2}; &:hover { ${UNDERLINE} } }`,
		],
		[
			"a plain line, then a variant line",
			"@a p-2; @a hover:underline;",
			`.card { ${P2} } .card:hover { ${UNDERLINE} }`,
			`.card { ${P2}; &:hover { ${UNDERLINE} } }`,
		],
		[
			"a nested rule between two lines",
			"@a hover:underline; &:focus { padding: 0; } @a active:line-through;",
			`.card { &:focus { padding: 0 } } .card:hover { ${UNDERLINE} } .card:active { ${STRIKE} }`,
			`.card { &:hover { ${UNDERLINE} } &:active { ${STRIKE} } &:focus { padding: 0 } }`,
		],
	])("%s", (_name, body, stylesheet, utility) => {
		const written = BODY_SURFACES.map(([, surface]) => surface(body));
		expect(written.map(({ codes }) => codes)).toEqual([[], []]);
		expect(written.map(({ css }) => collapse(css))).toEqual([stylesheet, utility]);
	});

	it("put a later line's child-selector rule after an earlier line's variant rule", () => {
		const css = expand(".row { @a hover:underline; @a space-x-4; }");
		expectInOrder(css, [".row:hover", ":where(.row > :not(:last-child))"]);
	});

	it("put a later line's rules after an earlier line's group rule at the document root", () => {
		// A `group-*` rule is emitted at the document root, after everything
		// beside the rule; a later line's rules follow it there, a child
		// selector's under the rules its own is nested in.
		expect(
			expand(".card { @a group; .t { @a group-hover:underline; @a hover:line-through; } }"),
		).toBe(`.card { .t { } } .card:hover .t { ${UNDERLINE} } .card .t:hover { ${STRIKE} }`);
		expect(
			expand(".card { @a group; .t { @a hover:line-through; @a group-hover:underline; } }"),
		).toBe(`.card { .t { } .t:hover { ${STRIKE} } } .card:hover .t { ${UNDERLINE} }`);
		const css = expand(".card { @a group; .t { @a group-hover:underline; @a space-x-4; } }");
		expectInOrder(css, [".card:hover .t {", ".card :where(.t > :not(:last-child)) {"]);
	});

	it("keep each rule's lines to that rule", () => {
		// A rule nested between its parent's two lines emits beside itself, and
		// the parent's later line still follows the parent's earlier one.
		expect(expand(".a { @a hover:underline; .b { @a hover:p-2; } @a active:line-through; }")).toBe(
			`.a { .b { } .b:hover { ${P2} } } .a:hover { ${UNDERLINE} } .a:active { ${STRIKE} }`,
		);
	});
});
