/**
 * The project's own variants (`@custom`, cascade/variants/custom.ts): the judge
 * that compiles a declaration into the wrapper every use shares, and a
 * declaration of a name a built-in already answers — reported where it is
 * declared (RI-1017), skipped, and sorted where the built-in's rule belongs.
 * This is the one suite of RI-1017: the ordering facet is a row of it.
 */

import { describe, expect, it } from "vitest";
import { type CascadeKey, compareCascadeKeys } from "../../src/cascade/ordering.js";
import { resolveVariant } from "../../src/cascade/variants.js";
import { compileCustomVariant } from "../../src/cascade/variants/custom.js";
import { cascadeKeyOf, wrapperSelector } from "../helpers/engine/cascade.js";
import { expectAscending } from "../helpers/kit/order.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { readTheme, shippedDefaults, withFixtures } from "../helpers/engine/theme.js";

const theme = shippedDefaults();

/** `@custom thing` names a state, so the built-in `group-` answers `group-thing`, and the second declaration is RI-1017. */
const GROUP_THING = "@custom thing (.foo);\n@custom group-thing (&.never-emitted);";

/**
 * The cascade key of a `color` rule under a variant stack, against the theme
 * `css` declares over the fixture scales — which reports exactly `codes`.
 */
function keysIn(css: string, codes: readonly string[]): (variants: string[]) => CascadeKey {
	const read = readTheme(css);
	expect(read.codes).toEqual(codes);
	const custom = withFixtures(["scales"], read.theme);
	return (variants) => cascadeKeyOf(["color"], variants, custom);
}

describe("compileCustomVariant", () => {
	it("compiles a declaration into the wrapper every use shares", () => {
		expect(
			compileCustomVariant({ kind: "selector", name: "hocus", selector: "&:hover, &:focus" }),
		).toEqual({
			wrapper: { kind: "selector", selector: "&:hover, &:focus" },
		});
		expect(
			compileCustomVariant({
				kind: "at-rule",
				name: "any-hover",
				selector: "&:hover",
				atRule: "@media (any-hover: hover)",
			}),
		).toEqual({
			wrapper: { kind: "at-rule", selector: "&:hover", atRule: "@media (any-hover: hover)" },
		});
		// The wrapper is what a class under the variant compiles with.
		expect(compileClasses(["hocus:underline"], "@custom hocus (&:hover, &:focus);").rules).toEqual([
			expect.objectContaining({ selector: ".hocus\\:underline:hover, .hocus\\:underline:focus" }),
		]);
	});

	it("holds a declaration to the documented 2,000 characters, and names the problem", () => {
		const selector = `&:is(${".x, ".repeat(700)}.y)`;
		const long = `&:is(${".x, ".repeat(370)}.y)`;
		expect(long.length).toBeGreaterThan(500);
		expect(compileCustomVariant({ kind: "selector", name: "long", selector: long })).toHaveProperty(
			"wrapper",
		);
		expect(compileCustomVariant({ kind: "selector", name: "huge", selector })).toEqual({
			problem: expect.objectContaining({
				code: "RI-1016",
				message: `[RI-1016] @custom "huge" selector exceeds 2000 characters (${selector.length}). Shorten it. The variant was skipped.`,
			}),
		});
	});

	it("refuses an at-rule that cannot wrap a rule, and a selector that sanitizes to nothing", () => {
		expect(
			compileCustomVariant({ kind: "at-rule", name: "bad", atRule: "@import url(x)" }),
		).toEqual({
			problem: expect.objectContaining({
				code: "RI-1052",
				message:
					'[RI-1052] @custom "bad" wraps its rule in `@import`, which can\'t hold one. Use @media, @supports, @container or @layer. The variant was skipped.',
			}),
		});
		expect(
			compileCustomVariant({ kind: "selector", name: "empty", selector: "{};" }),
		).toHaveProperty("problem");
		// The same policy as a bracket's: a parenthesis left open is refused, or
		// it would swallow the rule.
		expect(
			compileCustomVariant({ kind: "selector", name: "open", selector: "&:is(.a" }),
		).toHaveProperty("problem");
		// The inline form's at-rule is held to the same policy, and named as what it is.
		expect(
			compileCustomVariant({ kind: "at-rule", name: "open", atRule: "@media (width" }),
		).toEqual({
			problem: expect.objectContaining({
				code: "RI-1052",
				message: expect.stringContaining("an at-rule"),
			}),
		});
	});

	it("reports an unusable @custom once, at its declaration", () => {
		const { theme: read, codes } = readTheme("@custom bad (@import url(x));");
		expect(codes).toEqual(["RI-1052"]);
		expect(read.customVariants).toHaveLength(0);
	});
});

describe("a @custom of a name a built-in variant answers", () => {
	// A built-in is asked first, so such a declaration never applies. It used
	// to be kept in silence, and the class under the name stayed the built-in's.
	it.each([
		["a fixed name", "@custom open (&[data-state='open']);", "open"],
		["a name of a family", "@custom data-fancy (&:hover);", "data-fancy"],
		["a breakpoint the theme declares", "@breakpoint { md: 48rem; }\n@custom md (&:hover);", "md"],
		["a group test of a state the project names", GROUP_THING, "group-thing"],
	])("is reported and skipped: %s (RI-1017)", (_label, css, name) => {
		const { theme: read, codes, warnings } = readTheme(css);
		expect(codes).toEqual(["RI-1017"]);
		expect(warnings[0]).toContain(`@custom "${name}"`);
		expect(read.customVariants.map((variant) => variant.name)).not.toContain(name);
	});

	// The built-in that answers the name also places its rule, so the class
	// sorts where the rule the engine emits belongs (cascade/variants.ts).
	it("sorts the class where the built-in's rule belongs: a family's name with the family", () => {
		// `data-`/`aria-` accept every suffix, so `@custom data-fancy { &:hover }`
		// changes nothing about resolution: `data-fancy:p-1` still emits
		// `[data-fancy]`, the built-in attribute variant. Sorting it in the custom
		// tier put that rule after `dark:`, where the identically-shaped
		// `data-open:` sorts among the states.
		const key = keysIn("@custom data-fancy { &:hover { @slot; } }", ["RI-1017"]);
		expectAscending([key(["data-fancy"]), key(["dark"])], compareCascadeKeys);
		expect(compareCascadeKeys(key(["data-fancy"]), key(["data-open"]))).toBe(0);
	});

	it("sorts the class where the built-in's rule belongs: a group test with `group-*`", () => {
		// `@custom thing` makes `group-thing` a group test — the built-in `group-`
		// answers it over the state `thing` names — so the rule sorts in the
		// `group-*` block, not in the custom tier its own declaration would put it in.
		const { theme: read, codes } = readTheme(GROUP_THING);
		expect(codes).toEqual(["RI-1017"]);
		expect(wrapperSelector(resolveVariant("group-thing", read))).toBe(".group.foo &");
		const key = keysIn(GROUP_THING, ["RI-1017"]);
		expectAscending(
			[key(["group-hover"]), key(["group-thing"]), key(["before"])],
			compareCascadeKeys,
		);
	});

	it("leaves the class under the name the built-in's", () => {
		const { theme: read, codes } = readTheme("@custom open (&[data-state='open']);");
		expect(codes).toEqual(["RI-1017"]);
		expect(resolveVariant("open", read)).toEqual(resolveVariant("open", theme));
	});

	it.each([
		["a name no built-in has", "@custom hocus (&:hover, &:focus);"],
		["a breakpoint the theme does not declare", "@custom md (&:hover);"],
		["a family's prefix on a name it does not answer", "@custom not-touch (&:not(.touch));"],
		["a group test of a name nothing declares", "@custom group-thing (&:focus);"],
	])("is the project's own on %s", (_label, css) => {
		expect(readTheme(css).codes).toEqual([]);
	});

	it("sorts the project's own in the custom tier, after every built-in, whatever family its name reads as", () => {
		// Nothing built-in answers `group-thing` when no `@custom thing` is
		// declared, so the declaration is what resolves it, and RI cannot know what
		// it tests. Nor `not-touch`, which must not be mistaken for a `not-*` pseudo.
		const group = keysIn("@custom group-thing { &:focus { @slot; } }", []);
		expectAscending(
			[group(["group-hover"]), group(["dark"]), group(["group-thing"])],
			compareCascadeKeys,
		);
		const negation = keysIn("@custom not-touch (&:not(.touch));", []);
		expectAscending(
			[negation(["not-hover"]), negation(["dark"]), negation(["not-touch"])],
			compareCascadeKeys,
		);
	});

	it("is silenced by a comment above the declaration", () => {
		const { codes } = readTheme(
			"/* ri-disable-next-line RI-1017 */\n@custom open (&[data-state='open']);",
		);
		expect(codes).toEqual([]);
	});
});
