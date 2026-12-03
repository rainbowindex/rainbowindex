/**
 * The order rules are emitted in (cascade/ordering.ts): a variant's place in the
 * variant order, the cascade key a rule takes from its variants and its
 * properties, and the one comparator — key first, then selector — that the
 * compiler and the class sorter share: RI's own rules, each stated as a chain
 * (helpers/cascade.ts). Tailwind's own order, which this one follows — its tiers, its
 * ranks and its stacks, as recorded from Tailwind 4.3.3 — is held in
 * ordering-tailwind.test.ts; the property groups the key reads are
 * property-groups.test.ts's.
 */

import { describe, expect, it } from "vitest";
import {
	type CascadeKey,
	compareCascadeKeys,
	compareRules,
	computeCascadeKey,
	type VariantOrder,
	weightOrder,
	widthOrder,
} from "../../src/cascade/ordering.js";
import { PROPERTY_GROUPS } from "../../src/cascade/property-groups.js";
import { resolveVariantStack } from "../../src/cascade/variants.js";
import { PREFIX_FAMILIES } from "../../src/cascade/variants/families.js";
import { FIXED_VARIANTS } from "../../src/cascade/variants/fixed.js";
import { resolveWidthVariant } from "../../src/cascade/width.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { cascadeKeyOf, expectAscending, expectEmittedInOrder } from "../helpers/cascade.js";
import { compileClasses } from "../helpers/rules.js";
import { themeOf, withFixtures } from "../helpers/theme.js";

/** The fixture scales: the breakpoints the variant stacks below name. */
const theme = withFixtures(["scales"]);

/** The cascade key of a rule setting `properties` under `variants`, against the fixture scales. */
const keyOf = (properties: string[], variants: string[] = [], activeTheme = theme): CascadeKey =>
	cascadeKeyOf(properties, variants, activeTheme);

/** A fixed variant's weight: its tier times 100, plus its rank inside the tier. */
const weightOf = (name: string): number => FIXED_VARIANTS[name].weight;

/**
 * One variant's place in the variant order, read out of a cascade key whose
 * stack is that variant alone. The widths and the `group-`/`peer-`/`not-`
 * spellings have no weight to read instead.
 */
const variantOrderOf = (variant: string): VariantOrder => keyOf(["padding"], [variant]).variants[0];

/**
 * How two places in the variant order compare, read as the compiler reads
 * them: the cascade keys of two rules alike but for the one variant each is
 * wrapped in.
 */
const compareOrders = (a: VariantOrder, b: VariantOrder): number => {
	const under = (order: VariantOrder): CascadeKey => ({
		variants: [order],
		group: 0,
		groups: 1,
		declarations: 1,
	});
	return compareCascadeKeys(under(a), under(b));
};

/** Whether `a` takes an earlier place in the variant order than `b`. */
const precedes = (a: VariantOrder, b: VariantOrder): boolean => compareOrders(a, b) < 0;

/** The group a property the table does not name takes. */
const UNNAMED_GROUP = keyOf(["some-unknown-prop"]).group;

/** Emitted selectors, in emission order. */
const emitted = (classNames: string[], activeTheme: ResolvedTheme = theme): string[] =>
	compileClasses(classNames, activeTheme).rules.map((rule) => rule.selector);

describe("variant weights", () => {
	it("dark sits in the environment-media tier, above both width tiers", () => {
		// `dark:` outweighs a breakpoint and a state alike, which is where
		// Tailwind puts it. What has always mattered is only that it is not 0.
		expect(Math.floor(weightOf("dark") / 100)).toBe(7);
		expect(weightOf("dark")).toBeGreaterThan(weightOf("disabled"));
		expect(weightOf("dark")).toBeGreaterThan(weightOf("motion-safe"));
		expect(weightOf("dark")).toBeLessThan(weightOf("print"));
	});

	it("every weight names a tier from 1 to 9, so no variant sorts with the unvarianted rules", () => {
		// The order is `[tier, rank]`, read off a weight's digits: a weight below
		// 100 would be tier 0, which is where a rule with no variant sorts.
		for (const [name, { weight }] of Object.entries(FIXED_VARIANTS)) {
			expect(Math.floor(weight / 100), name).toBeGreaterThanOrEqual(1);
			expect(Math.floor(weight / 100), name).toBeLessThanOrEqual(9);
		}
	});

	it("weighs the prefix families in tier 3, after inert, each where its row of the table says", () => {
		// Each family states its weights on its row (`PrefixFamily.weights`), so
		// this reads them from there, in Tailwind's order, and checks each family
		// resolves to its row's place.
		const stated: Readonly<Record<string, number>> = Object.assign(
			{},
			...PREFIX_FAMILIES.map(({ weights }) => weights ?? {}),
		);
		const placed: Readonly<Record<string, string>> = {
			in: "in-[.card]",
			has: "has-[img]",
			aria: "aria-checked",
			data: "data-open",
			"nth-child": "nth-3",
			"nth-last-child": "nth-last-3",
			"nth-of-type": "nth-of-type-3",
			"nth-last-of-type": "nth-last-of-type-3",
			supports: "supports-[display:grid]",
		};
		expect(Object.keys(stated).sort()).toEqual(Object.keys(placed).sort());
		const weights = Object.keys(placed).map((family) => stated[family]);
		expectAscending([weightOf("inert"), ...weights], (a, b) => a - b);
		for (const weight of weights) expect(Math.floor(weight / 100)).toBe(3);
		for (const [family, variant] of Object.entries(placed)) {
			expect(variantOrderOf(variant), variant).toEqual(weightOrder(stated[family]));
		}
	});

	it("a named group ranks with the state it tests, not with the unknowns", () => {
		// `group-hover/item:` is `group-hover:` on a named group; Tailwind gives it
		// the next slot, RI the same one, and the selector then decides.
		expect(variantOrderOf("group-hover/item")).toEqual(variantOrderOf("group-hover"));
		expect(variantOrderOf("peer-checked/x")).toEqual(variantOrderOf("peer-checked"));
	});
});

describe("a width's place", () => {
	const widths = themeOf("@breakpoint { sm: 40rem; md: 48rem; }");
	const order = (variant: string): VariantOrder => {
		const resolved = resolveWidthVariant(variant, widths);
		if (resolved === null) throw new Error(`"${variant}" is not a width`);
		return resolved.order;
	};

	it("is its length in pixels, em and rem at 16", () => {
		expect(order("min-[640px]")).toEqual(order("sm"));
		expect(order("min-[40em]")).toEqual(order("sm"));
		expectAscending([order("sm"), order("min-[700px]"), order("md")], compareOrders);
	});

	it("puts a length with no px value after every length that has one, within its half", () => {
		const viewport = widthOrder({ container: null, test: ">=", length: "50vw", px: null });
		expect(precedes(order("min-[4000px]"), viewport)).toBe(true);
		const below = widthOrder({ container: null, test: "<", length: "50vw", px: null });
		expect(precedes(order("max-[10px]"), below)).toBe(true);
		expect(precedes(below, order("sm"))).toBe(true);
	});

	it("takes one place for two lengths with no px value, so a stack's next variant decides", () => {
		expect(compareOrders(order("min-[50vw]"), order("min-[50vw]"))).toBe(0);
		expect(compareOrders(order("min-[50vw]"), order("min-[30ch]"))).toBe(0);
		expect(compareOrders(order("max-[50vw]"), order("max-[30ch]"))).toBe(0);
		// A stack that runs out first sorts first, as `min-[20rem]:` does.
		for (const width of ["min-[50vw]", "min-[30ch]", "max-[50vw]", "min-[20rem]"]) {
			const plain = `${width}:p-1`;
			const stacked = `${width}:motion-safe:p-1`;
			const rules = compileClasses([stacked, plain], widths).rules.map((rule) => rule.selector);
			expect(
				rules.map((selector) => selector.includes("motion-safe")),
				width,
			).toEqual([false, true]);
		}
	});

	it("orders every length to the whole pixel, however long", () => {
		// The order is compared field by field, so no length is too long to hold.
		expectAscending(
			[order("min-[4000px]"), order("min-[4090px]"), order("min-[6000px]")],
			compareOrders,
		);
		expect(precedes(order("max-[6000px]"), order("max-[5000px]"))).toBe(true);
		expect(order("min-[5000.4px]")).toEqual(order("min-[5000px]"));
	});
});

describe("computeCascadeKey", () => {
	it("an unvarianted rule's group is its lowest property group", () => {
		expect(keyOf(["padding-inline"]).group).toBe(PROPERTY_GROUPS["padding-inline"]);
		expect(keyOf(["overflow", "text-overflow", "white-space"]).group).toBe(
			PROPERTY_GROUPS["white-space"],
		);
	});

	it("puts a property the table does not name above every group it does", () => {
		// An arbitrary property's rule, or a custom utility's own, sorts after the
		// built-in utilities.
		for (const [property, group] of Object.entries(PROPERTY_GROUPS)) {
			expect(UNNAMED_GROUP, property).toBeGreaterThan(group);
		}
	});

	it("a variant sorts after every unvarianted rule", () => {
		// `zoom` takes the last group a built-in names, so the variant is what
		// carries a rule past it.
		for (const variant of ["hover", "dark"]) {
			expectAscending([keyOf(["zoom"]), keyOf(["padding"], [variant])], compareCascadeKeys);
		}
	});

	/**
	 * Variant stacks in ascending cascade order, one chain per rule: the keys of
	 * a rule setting `color` under each stack, compared as the compiler compares
	 * them. A stack's every variant is compared whole, heaviest first.
	 */
	const KEY_CHAINS: Readonly<Record<string, readonly (readonly string[])[]>> = {
		// `sm:hover:` is a `sm:` rule that also wants :hover, so it sits with the
		// other `sm:` rules — after every state-only rule, before `lg:`, and below
		// `dark:`. Summing the tiers instead let the state carry the stack past the
		// breakpoint.
		"a stack is ordered by its heaviest variant, not by a sum of its tiers": [
			["focus"],
			["sm", "hover"],
			["sm", "focus"],
			["lg"],
			["lg", "hover"],
			["@sm"],
			["dark"],
			["dark", "hover"],
		],
		"a breakpoint outweighs a state, and a container query outweighs a breakpoint": [
			["disabled"],
			["sm"],
			["xl"],
			["@sm"],
			["@md"],
			["dark"],
		],
		// The heaviest variant decides, and in both pairs that is the breakpoint,
		// so the state each stack also carries cannot move it.
		"the wider breakpoint still wins when the stacks differ in another tier": [
			["sm", "focus"],
			["lg", "hover"],
		],
		// A width pushed down to third by a container query and `dark:` orders by
		// its length to the whole pixel, exactly as it does from the first.
		"a width still orders by length from the third place of a stack": [
			["sm", "@sm", "dark"],
			["lg", "@sm", "dark"],
		],
		// `hover` wins as it does in Tailwind (ordering-tailwind.test.ts holds
		// every such pair).
		"a third variant separates two stacks that agree on the two above it": [
			["sm", "dark", "hover"],
			["sm", "dark", "focus"],
		],
		// Under three shared variants `first:` precedes `last:` as it does on its
		// own, and the stack that runs out first sorts first.
		"a fourth variant separates two stacks that agree on the three above it": [
			["sm", "dark", "hover"],
			["sm", "dark", "hover", "first"],
			["sm", "dark", "hover", "last"],
		],
		// The compounded variant's order is carried whole, so `not-sm:` and
		// `not-min-[700px]:` are as far apart as `sm:` and `min-[700px]:`.
		"a not- of a width orders by the width's length, as the width does": [
			["not-sm"],
			["not-min-[700px]"],
			["not-min-[701px]"],
		],
		// A width's length is its rank inside its own tier's order space, so the
		// tier order holds: every viewport width before every container width,
		// both before `dark`.
		"a width's length never reaches the next tier, however long it is": [
			["min-[99999px]"],
			["@sm"],
			["@lg"],
			["dark"],
		],
		"a group-/peer- test sits in the lowest tier, because it retargets the match": [
			["group-checked"],
			["before"],
		],
		"a deeper stack in the same tier follows the shallower one": [["focus"], ["focus", "hover"]],
	};

	it.each(Object.entries(KEY_CHAINS))("%s", (_rule, stacks) => {
		expectAscending(
			stacks.map((variants) => [variants, keyOf(["color"], [...variants])] as const),
			(a, b) => compareCascadeKeys(a[1], b[1]),
			([variants]) => `${variants.join(":")}:`,
		);
	});

	it.each([
		"data-open",
		"data-[state=open]",
		"aria-checked",
		"has-[a]",
		"not-hover",
		"nth-[3]",
		"nth-last-of-type-[3]",
		"supports-[display:grid]",
		"group-checked",
		"peer-[.x]",
	])(
		"an attribute or relational variant, %s, is ranked with the states, not as unknown",
		(variant) => {
			expect(
				compareCascadeKeys(keyOf(["color"], [variant]), keyOf(["color"], ["dark"])),
			).toBeLessThan(0);
		},
	);

	it("a group-/peer- test sits in the lowest tier, because it retargets the match", () => {
		expect(
			compareCascadeKeys(keyOf(["color"], ["group-checked"]), keyOf(["color"], ["before"])),
		).toBeLessThan(0);
	});

	it("a custom variant stays in the custom tier even when its name reads as a family", () => {
		// `@custom not-touch { … }` is the project's own variant; RI has no idea
		// what it tests, so it must not be mistaken for a `not-*` pseudo.
		const custom = withFixtures(["scales"], themeOf("@custom not-touch (&:not(.touch));"));
		const key = (variants: string[]) => keyOf(["color"], variants, custom);
		expectAscending([key(["not-hover"]), key(["dark"]), key(["not-touch"])], compareCascadeKeys);
	});

	it("a rule covering more of a group sorts before one covering less", () => {
		// Same lowest group, so only the breadth can put the reset first.
		expectAscending([keyOf(["position", "width"]), keyOf(["position"])], compareCascadeKeys);
		expectAscending(
			[
				keyOf(["border-start-start-radius", "border-end-start-radius"]),
				keyOf(["border-end-start-radius"]),
			],
			compareCascadeKeys,
		);
	});

	it("holds every variant, heaviest first, and what breaks a tie between two rules", () => {
		const declarations = ["position", "width", "height"].map((property) => ({
			property,
			value: "x",
		}));
		expect(computeCascadeKey({ declarations, nested: [] }, [])).toEqual({
			variants: [],
			group: PROPERTY_GROUPS.position,
			groups: 3,
			declarations: 3,
		});
		const stack = resolveVariantStack(["hover", "md", "dark", "focus"], theme);
		if (!stack.ok) throw new Error(`"${stack.unknown}" does not resolve`);
		const [hover, md, dark, focus] = stack.orders;
		expect(computeCascadeKey({ declarations, nested: [] }, stack.orders)).toEqual({
			variants: [dark, md, focus, hover],
			group: PROPERTY_GROUPS.position,
			groups: 3,
			declarations: 3,
		});
	});

	it("prototype-chain property/variant names get the unknown defaults, not Object.prototype members", () => {
		// A plain-object table would resolve these through the prototype chain
		// to functions, corrupting the sort.
		expect(PROPERTY_GROUPS["constructor"]).toBeUndefined();
		expect(keyOf(["constructor"])).toEqual(keyOf(["some-unknown-prop"]));
		// A variant name is looked up by the resolver's own tables, none of which
		// answers a prototype member: the class is dropped (RI-1004) rather than
		// sorted by a function.
		for (const name of ["valueOf", "toString", "__proto__", "constructor"]) {
			expect(resolveVariantStack([name], theme)).toEqual({ ok: false, unknown: name });
		}
		expect(keyOf(["hasOwnProperty"], ["hover", "dark"]).group).toBe(UNNAMED_GROUP);
	});
});

describe("compareRules", () => {
	/** A key with no variant, whose lowest property group is `group`. */
	const key = (group: number, groups = 1): CascadeKey => ({
		variants: [],
		group,
		groups,
		declarations: groups,
	});
	const rule = (order: CascadeKey, selector: string) => ({ order, rule: { selector } });

	it("orders by cascade key first, whatever the selectors", () => {
		const rules = [rule(key(2), ".a"), rule(key(1, 1), ".z"), rule(key(1, 2), ".y")];
		expect(rules.sort(compareRules).map((r) => r.rule.selector)).toEqual([".y", ".z", ".a"]);
	});

	it("breaks a tie by selector, code point by code point", () => {
		const rules = [".é", ".b", ".B", ".a"].map((selector) => rule(key(1), selector));
		expect(rules.sort(compareRules).map((r) => r.rule.selector)).toEqual([".B", ".a", ".b", ".é"]);
	});

	it("is the order a compile emits ties in, whatever order the classes came in", () => {
		// Two rules in one group tie on their key, so scan order would decide
		// them if the selector did not.
		expect(emitted(["pt-8", "pt-4"])).toEqual([".pt-4", ".pt-8"]);
		expect(compileClasses(["pt-8", "pt-4"], theme).css).toBe(
			compileClasses(["pt-4", "pt-8"], theme).css,
		);
		expect(emitted(["hover:pt-8", "hover:pt-4"])).toEqual([
			".hover\\:pt-4:hover",
			".hover\\:pt-8:hover",
		]);
		expect(compileClasses(["hover:pt-8", "hover:pt-4"], theme).css).toBe(
			compileClasses(["hover:pt-4", "hover:pt-8"], theme).css,
		);
	});
});

describe("emitted cascade order", () => {
	/**
	 * Classes whose rules are emitted in the order listed, whatever order they
	 * are handed to the compiler in — one row per rule, each row the chains that
	 * state it, against the fixture scales.
	 */
	const EMITTED_CHAINS: Readonly<Record<string, readonly (readonly string[])[]>> = {
		// `.text-white` sorts after `.dark\:text-black` by name; with no weight for
		// `dark` the name decided, and the dark rule never applied. (The fixture
		// theme is under the media strategy.)
		"dark: follows its base under the media strategy, whatever the class names": [
			["text-white", "dark:text-black"],
			["hidden", "dark:block"],
			["shadow-none", "dark:shadow-initial"],
			["md:text-white", "dark:md:text-black"],
		],
		// An element that is both hovered and disabled inside `.group` has to take
		// the `group-disabled:` colour, because `disabled:` beats `hover:` on the
		// element itself. Ranking every unweighted `group-*` one slot below the ten
		// that had weights reversed exactly this pair. The blocks themselves: every
		// not-*, then every group-*, then every peer-*; an arbitrary selector closes
		// its block, as an unknown variant.
		"a group-/peer- state wins over a lighter one, whatever the states are": [
			["group-hover:p-1", "group-disabled:p-2"],
			["group-checked:p-1", "group-hover:p-2"],
			["peer-hover:p-1", "peer-disabled:p-2"],
			["not-hover:p-1", "not-focus:p-2"],
			["not-disabled:p-1", "group-first:p-2", "peer-checked:p-3"],
			["group-disabled:p-1", "group-[.x]:p-2", "peer-checked:p-3"],
		],
		// At a wide viewport, hovered and focused, `lg:hover:p-1` wins.
		"the wider breakpoint still wins when the stacks differ in another tier": [
			["sm:focus:p-2", "lg:hover:p-1"],
			["max-lg:focus:p-2", "sm:hover:p-1"],
		],
		// `focus:hover:` and `focus:` weigh the same; `.focus\:hover\:no-underline`
		// sorts before `.focus\:underline` by name.
		"a variant stack follows a shallower stack of the same tier": [
			["focus:underline", "focus:hover:no-underline"],
		],
		"a multi-property utility precedes the narrower utilities it covers": [
			["truncate", "whitespace-normal"],
			["truncate", "text-clip"],
			["focus:not-sr-only", "focus:fixed"],
			["focus:not-sr-only", "focus:absolute"],
			["rounded-l-[4px]", "rounded-bl-[0]"],
			["rounded-r-[4px]", "rounded-br-[0]"],
			["rounded-s-[4px]", "rounded-es-[0]"],
			["size-4", "w-2"],
			["line-clamp-2", "block"],
		],
		"a reset follows the composable utilities it resets": [
			["scale-x-50", "scale-none"],
			["scale-x-50", "scale-3d"],
			["translate-x-4", "translate-none"],
			["tabular-nums", "normal-nums"],
		],
		// `space-x-4` and `divide-x-2` reset their reverse flag beside what reads
		// it; `corner-*` resets the radius scale beside its shape.
		"a flag follows the utility that resets it, so setting it wins": [
			["space-x-4", "space-x-reverse"],
			["space-y-4", "space-y-reverse"],
			["divide-x-2", "divide-x-reverse"],
			["divide-y", "divide-y-reverse"],
			["corner-bevel", "rounded-scale-2"],
		],
		"a property sorts in its family, before the ones nothing names": [
			["box-border", "block", "w-4"],
			["scale-50", "origin-center", "[foo:bar]"],
			["snap-x", "snap-center", "[foo:bar]"],
		],
		"shorthands precede their longhands across border, outline, decoration and background": [
			["border-[red]", "border-y-[blue]"],
			["[border:1px_solid_red]", "border-t-2"],
			["[border:1px_solid_red]", "border-dashed"],
			["outline-hidden", "outline-dashed"],
			["[text-decoration:underline]", "[text-decoration-line:none]"],
			["[background:red]", "bg-[url(/a.png)]"],
			["[background:red]", "bg-linear-to-r"],
		],
		"`all` precedes every other property": [["[all:unset]", "block", "w-full"]],
		"via-* follows from-* and to-*, so its three-stop list wins": [
			["from-[red]", "via-[green]"],
			["to-[blue]", "via-[green]"],
		],
		// Width variants order by length, not by name: the `max-` half widest
		// first, then the `min-` half narrowest first.
		"width variants order by length, not by name": [
			["max-xl:p-8", "max-lg:p-4", "min-[600px]:p-2", "md:p-1", "min-[1000px]:p-4", "lg:p-2"],
		],
		"container width variants order by length within the container tier": [
			["@max-lg:p-4", "@max-md:p-2", "@sm:p-3", "@sidebar/md:p-5", "@lg:p-1"],
		],
	};

	it.each(Object.entries(EMITTED_CHAINS))("%s", (_rule, chains) => {
		for (const chain of chains) expectEmittedInOrder(chain, theme);
	});

	/** Chains under a theme of their own: the breakpoints each row declares. */
	const THEMED_CHAINS: readonly (readonly [rule: string, css: string, chain: readonly string[]])[] =
		[
			// 40rem = 640px < 700px, though "a" < "sm" by name.
			[
				"orders breakpoints by length, px against rem at 16px, not by name",
				"@breakpoint { a: 700px; sm: 40rem; }",
				["sm:p-4", "a:p-4"],
			],
			// "huge" < "wide" by name, but wide (100rem) is the smaller breakpoint.
			[
				"orders two rem breakpoints by length, not by name",
				"@breakpoint { wide: 100rem; huge: 120rem; }",
				["wide:p-4", "huge:p-4"],
			],
			[
				"orders a breakpoint with no px length after those with one",
				"@breakpoint { a: 10vw; sm: 40rem; }",
				["sm:p-4", "a:p-4"],
			],
			// A breakpoint outweighs a state, as it does in Tailwind: at a wide
			// viewport `2xl:p-4` wins over `hover:p-8` even while hovered.
			[
				"puts a declared breakpoint after a state, and orders two of them by length",
				"@breakpoint { 2xl: 96rem; 3xl: 120rem; }",
				["hover:p-4", "2xl:p-4", "3xl:p-4"],
			],
			// A container query on them orders the same way, inside the container tier.
			[
				"orders two declared container queries by length",
				"@breakpoint { 2xl: 96rem; 3xl: 120rem; }",
				["@2xl:p-4", "@3xl:p-4"],
			],
			[
				"named max- variants order by the breakpoint's length, widest first",
				"@breakpoint { md: 48rem; tablet: 50rem; }",
				["max-tablet:p-4", "max-md:p-2"],
			],
			[
				"named container variants order by their breakpoint's length",
				"@breakpoint { sm: 40rem; md: 48rem; lg: 64rem; xl: 80rem; 2xl: 96rem; }",
				["@sidebar/sm:p-4", "@xl:p-4", "@sidebar/2xl:p-4"],
			],
		];

	it.each(THEMED_CHAINS)("%s", (_rule, css, chain) => {
		expectEmittedInOrder(chain, themeOf(css));
	});

	it("min-width and bare breakpoints of the same length tie on width", () => {
		expect(keyOf(["padding"], ["md"]).variants).toEqual(keyOf(["padding"], ["min-md"]).variants);
	});
});
