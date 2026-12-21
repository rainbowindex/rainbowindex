/**
 * The variant order against Tailwind's own (cascade/ordering.ts): everything
 * recorded from Tailwind 4.3.3's `getClassOrder` — the tier of each fixed
 * variant, the ranks inside a tier, the order of tier 1's compound blocks and
 * every stack a shared order has to agree on — with the one place RI keeps an
 * order of its own ledgered beside it. A re-recording after a Tailwind upgrade
 * is an edit to this file alone; RI's own ordering rules are ordering.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { compareCascadeKeys, compareVariantOrders } from "../../src/cascade/ordering.js";
import {
	cascadeKeyOf,
	emittedPositions,
	fixedOrderOf,
	variantOrderOf,
} from "../helpers/engine/cascade.js";
import { expectAscending } from "../helpers/kit/order.js";
import { type Allowed, type Hit, holdRule } from "../helpers/checkout/policy.js";
import { rows } from "../helpers/kit/rows.js";
import { withFixtures } from "../helpers/engine/theme.js";

/** The fixture scales, whose breakpoints the stacks name, under the media dark strategy. */
const theme = withFixtures(["scales"]);

/**
 * Two variants, compared by their places in the variant order. The widths and
 * the `group-`/`peer-`/`not-` spellings have no row of their own in the table
 * to read instead.
 */
const byPlace = (a: string, b: string): number =>
	compareVariantOrders(variantOrderOf(a, theme), variantOrderOf(b, theme));

/** A stack's variants: `sm:dark:hover:` is `["sm", "dark", "hover"]`. */
const variantsOf = (stack: string): string[] => stack.split(":").filter(Boolean);

// ---------------------------------------------------------------------------
// Recorded from Tailwind 4.3.3
// ---------------------------------------------------------------------------

/** The tier Tailwind 4.3.3 puts a sample of fixed variants in. 5 and 6 are the width tiers, which carry a length instead of a rank. */
const TAILWIND_TIERS: readonly (readonly [variant: string, tier: number])[] = [
	["*", 1],
	["**", 1],
	["before", 2],
	["marker", 2],
	["details-content", 2],
	["first", 2],
	["only-of-type", 2],
	["hover", 3],
	["disabled", 3],
	["empty", 3],
	["open", 3],
	["inert", 3],
	["motion-safe", 4],
	["contrast-less", 4],
	["portrait", 7],
	["rtl", 7],
	["dark", 7],
	["starting", 7],
	["noscript", 7],
];

/** Fixed variants inside one tier, each band ascending as Tailwind 4.3.3 ranks them. */
const TAILWIND_RANKS: readonly (readonly string[])[] = [
	["first-letter", "marker", "file", "details-content", "before", "after", "first", "last"],
	["visited", "open", "checked", "empty", "focus-within", "hover", "focus", "disabled", "inert"],
	["motion-safe", "motion-reduce", "contrast-more", "contrast-less"],
	["portrait", "landscape", "ltr", "rtl", "dark", "starting", "print", "noscript"],
];

/**
 * Tier 1 in Tailwind 4.3.3's order: the two retargeting variants, then the
 * whole `not-*` block, then the whole `group-*` block, then the whole `peer-*`
 * one — and inside a block, the order of the variant each name compounds,
 * ending with the arbitrary selector because that is an unknown variant.
 */
const TAILWIND_TIER_1_ORDER: readonly string[] = [
	"*",
	"**",
	"not-first",
	"not-hover",
	"not-focus",
	"not-disabled",
	"not-data-open",
	"not-sm",
	"not-dark",
	"not-print",
	"not-[.x]",
	"group-first",
	"group-checked",
	"group-focus-within",
	"group-hover",
	"group-focus",
	"group-active",
	"group-disabled",
	"group-has-[a]",
	"group-aria-checked",
	"group-data-open",
	"group-[.x]",
	"peer-checked",
	"peer-hover",
	"peer-disabled",
	"peer-[.x]",
];

/**
 * Tailwind 4.3.3's emission order for these variant stacks, ascending, read off
 * `getClassOrder` against `bench/node_modules/tailwindcss` and written down here
 * so the assertion needs no Tailwind at run time.
 *
 * The stacks cover every band of the variant order and the shapes that used to
 * cross bands: a width against a state, a width against `dark:`, a container
 * query against a width, the two orders of one pair, and the attribute families
 * that had no weight at all.
 *
 * Tier 1 is covered by more than one name per block on purpose. Sampling it
 * through the two names that happened to be weighted individually
 * (`group-hover:`, `peer-focus:`) left the whole open family outside the
 * assertion, and `group-disabled:` losing to `group-hover:` passed unnoticed.
 */
const TAILWIND_STACK_ORDER: readonly string[] = [
	"",
	"*:",
	"**:",
	"not-hover:",
	"not-focus:",
	"group-checked:",
	"group-hover:",
	"*:group-hover:",
	"group-disabled:",
	"group-[.foo]:",
	"peer-checked:",
	"peer-focus:",
	"peer-disabled:",
	"peer-[.foo]:",
	"marker:",
	"before:",
	"after:",
	"first:",
	"last:",
	"empty:",
	"hover:",
	"focus:",
	"focus:hover:",
	"hover:focus:",
	"active:",
	"disabled:",
	"inert:",
	"has-[a]:",
	"aria-checked:",
	"data-open:",
	"nth-[3]:",
	"supports-[display:grid]:",
	"motion-safe:",
	"contrast-more:",
	"max-[700px]:",
	"max-lg:",
	"max-lg:focus:",
	"max-md:",
	"max-sm:",
	"min-[50em]:",
	"min-[700px]:",
	"sm:",
	"sm:hover:",
	"sm:focus:",
	"md:",
	"lg:",
	"lg:hover:",
	"lg:focus:",
	"xl:",
	"@max-lg:",
	"@sm:",
	"@md:",
	"@md:hover:",
	"rtl:",
	"dark:",
	"dark:hover:",
	"sm:dark:hover:",
	"dark:md:",
	"md:dark:",
	"starting:",
	"print:",
	"forced-colors:",
];

/**
 * The pairs RI deliberately orders the other way, each with the reason.
 *
 * Tailwind's width comparator (`Ee` in tailwindcss/dist/lib.mjs) strips the
 * digits off a length and compares the *unit letters* before the number, so
 * every `px`-spelled width sorts before every `rem`-spelled one whatever the two
 * lengths are, and an `em` one before both. RI normalises px, em and rem to
 * pixels and orders by the result, which is what docs/class-syntax.md promises:
 * the narrower condition wins where two overlap. So the deviation is about
 * units, not about brackets — `min-[44rem]:` lands between `sm:` and `md:` under
 * both engines, and `max-[44rem]:` between `max-md:` and `max-sm:` — and it bites
 * on both halves of the tier, because the shipped preset declares every
 * breakpoint in rem.
 *
 * `a < b` means the table (so Tailwind) has `a` before `b` and RI emits it
 * after. An entry that stops naming a real difference fails as a stale one
 * (`holdRule`), so this list can shrink but not rot.
 */
const WIDTH_ORDER_DEVIATIONS: readonly Allowed[] = [
	...[
		["max-[700px]:", "max-lg:"],
		["max-[700px]:", "max-lg:focus:"],
		["max-[700px]:", "max-md:"],
	].map(([a, b]) => ({
		where: `${a} < ${b}`,
		why: "px against rem, `max-` half: 700px is narrower than max-lg and max-md",
	})),
	...[
		["min-[50em]:", "min-[700px]:"],
		["min-[50em]:", "sm:"],
		["min-[50em]:", "sm:hover:"],
		["min-[50em]:", "sm:focus:"],
		["min-[50em]:", "md:"],
	].map(([a, b]) => ({
		where: `${a} < ${b}`,
		why: "em against px and rem, min-width half: 50em is 800px",
	})),
	...[
		["min-[700px]:", "sm:"],
		["min-[700px]:", "sm:hover:"],
		["min-[700px]:", "sm:focus:"],
	].map(([a, b]) => ({ where: `${a} < ${b}`, why: "px against rem, min-width half" })),
];

/**
 * The pairs only a third variant separates: three variants against three,
 * agreeing on the two heaviest. Every variant is compared whole (see
 * `CascadeKey`), so all 484 such pairs a 478,731-pair sweep of RI against
 * Tailwind 4.3.3 found order as Tailwind orders them; these four stand for them.
 *
 * `[a, b]` is Tailwind's order, and the test below asserts RI's key agrees, so
 * coarsening the third variant fails here rather than in a sweep nobody runs.
 */
const THIRD_VARIANT_ORDER: ReadonlyArray<readonly [string, string]> = [
	["sm:dark:hover:", "sm:dark:focus:"],
	["sm:lg:hover:", "sm:lg:focus:"],
	["sm:hover:dark:", "sm:focus:dark:"],
	["group-hover:sm:dark:", "group-focus:sm:dark:"],
];

describe("Tailwind parity for the variant tiers and ranks", () => {
	describe("each fixed variant is in Tailwind 4.3.3's tier", () => {
		rows(TAILWIND_TIERS, (name, tier) => {
			expect(fixedOrderOf(name)[0]).toBe(tier);
		});
	});

	describe("ranks a tier as Tailwind does", () => {
		rows(
			TAILWIND_RANKS.map((band) => [band.join(" < "), band] as const),
			(_band, band) => {
				expectAscending(band, (a, b) => compareVariantOrders(fixedOrderOf(a), fixedOrderOf(b)));
			},
		);
	});

	it("a compound spelling ranks by the variant it compounds, in Tailwind's block order, all of it inside tier 1", () => {
		// A single prefix constant per block — which is what every name outside a
		// weighted ten had — put `group-disabled:` one rank BELOW `group-hover:`,
		// so the hover colour won on an element that was both. And the block a
		// name lands in is the claim: `not-print` compounds a tier-7 variant and
		// `not-sm` a width, and both still sort below `::first-letter`, the first
		// of tier 2.
		expectAscending([...TAILWIND_TIER_1_ORDER, "first-letter"], byPlace);
	});
});

describe("Tailwind parity for variant stack order", () => {
	it("orders every stack as Tailwind 4.3.3 does, but for the ledgered width pairs", () => {
		const stacks = TAILWIND_STACK_ORDER;
		const classNames = stacks.map((stack, i) => `${stack}p-${i + 1}`);
		// Each class's position in the emitted sheet, by its first rule. `*:` and
		// the relational variants rewrite `&`, so the class can sit anywhere in the
		// selector: it is matched wherever it is, but only whole.
		const positions = emittedPositions(classNames, theme).map(([, at]) => at);
		expect(
			classNames.filter((_, i) => positions[i] < 0),
			"not emitted",
		).toEqual([]);
		// Every pair the two engines order differently: Tailwind has the first
		// before the second, and RI emits it after.
		const divergent: Hit[] = [];
		for (let i = 0; i < stacks.length; i++) {
			for (let j = i + 1; j < stacks.length; j++) {
				if (positions[i] > positions[j]) divergent.push({ where: `${stacks[i]} < ${stacks[j]}` });
			}
		}
		holdRule(
			divergent,
			{ allowed: WIDTH_ORDER_DEVIATIONS },
			"order the pair as Tailwind does, or ledger why RI does not",
		);
	});

	it("every pair only a third variant separates orders as Tailwind orders it", () => {
		for (const pair of THIRD_VARIANT_ORDER) {
			for (const stack of pair) expect(variantsOf(stack).length, stack).toBe(3);
			expectAscending(pair, (a, b) =>
				compareCascadeKeys(
					cascadeKeyOf(["color"], variantsOf(a), theme),
					cascadeKeyOf(["color"], variantsOf(b), theme),
				),
			);
		}
	});
});
