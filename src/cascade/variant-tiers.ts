/**
 * The variant order, written once — the data behind the variant half of
 * cascade/ordering.ts, as cascade/property-groups.ts is the data behind its
 * property half.
 *
 * {@link VARIANT_TIERS} is the tiers in cascade order, and each tier its
 * variants in cascade order: a variant's place is its tier's index and then its
 * own index inside the tier, and only the order of two places means anything.
 * Adding a variant is adding its name where it sorts; nothing else is numbered.
 *
 * The tiers, and the ranks inside them, are Tailwind 4.3.3's own variant
 * order, read off its `getClassOrder` rather than invented here, because that
 * order is half of what makes two engines agree about which of two rules wins.
 * `__tests__/cascade/ordering-tailwind.test.ts` holds the table to the recorded
 * order, and `__tests__/cascade/ordering.test.ts` holds every name in it to a
 * variant that resolves.
 *
 * A name is either a fixed variant (`hover`, cascade/variants/fixed.ts) or,
 * ending in `-`, the prefix of a family (`data-`, cascade/variants/families.ts),
 * every variant of which takes the one place. No fixed name ends in `-`, so the
 * two never meet.
 */

/**
 * How a tier ranks what it holds: by a list of names, each its index; by a
 * length, which a list cannot enumerate (`widthOrder` in cascade/ordering.ts);
 * or not at all, everything in it taking one place.
 */
type TierRanks = readonly string[] | "by length" | "one place";

/** One tier: the name the code that places a variant in it reads, and its ranks. */
interface VariantTier {
	readonly tier: string;
	readonly ranks: TierRanks;
}

/**
 * The variant order: the tiers in cascade order, each a tier's variants in
 * cascade order. Lower emits earlier, so a later variant's rule wins.
 *
 * Why the tiers stand where they do:
 *
 * - **Tier 0 holds no variant.** It is where a rule with no variant sorts, and
 *   since nothing is placed in it, every variant rule sorts after the
 *   unvarianted ones: `text-white dark:text-black` flips in dark mode.
 * - **Retargeting and the compound spellings come first.** `*` and `**` move
 *   the match off the element, and Tailwind puts them below everything else.
 *   `not-`, `group-` and `peer-` are three blocks after them, not three ranks:
 *   each block is ordered inside by the whole order of the variant it
 *   compounds (`relationalOrder`), so `group-disabled:` follows `group-hover:`
 *   exactly as `disabled:` follows `hover:`.
 * - **Then the element's parts and its place among siblings**, then its
 *   **state**, closed by the attribute and relational tests (`inert` and the
 *   families from `in-` to `supports-`), each family in one place.
 * - **The media conditions are one thing split in two by the widths.** The
 *   split is Tailwind's registration order rather than a meaning:
 *   `motion-safe` below the widths, `dark` above them. Matching it is what
 *   makes two engines agree.
 * - **The two width tiers rank by length**, to the whole pixel, so
 *   `min-[437px]` takes its place between `sm` and `md`; the viewport's before
 *   the container's.
 * - **An unknown variant sorts last**: an arbitrary selector, or a project's
 *   own `@custom` variant, whose meaning RI cannot know.
 */
export const VARIANT_TIERS = [
	{ tier: "unvarianted", ranks: [] },
	{ tier: "relational", ranks: ["*", "**", "not-", "group-", "peer-"] },
	{
		tier: "element",
		ranks: [
			// Part of the element.
			"first-letter",
			"first-line",
			"marker",
			"selection",
			"file",
			"placeholder",
			"backdrop",
			"details-content",
			"before",
			"after",
			// Position among siblings.
			"first",
			"last",
			"only",
			"odd",
			"even",
			"first-of-type",
			"last-of-type",
			"only-of-type",
		],
	},
	{
		tier: "state",
		ranks: [
			"visited",
			"target",
			"open",
			"default",
			"checked",
			"indeterminate",
			"placeholder-shown",
			"autofill",
			"optional",
			"required",
			"valid",
			"invalid",
			"user-valid",
			"user-invalid",
			"in-range",
			"out-of-range",
			"read-only",
			"empty",
			"focus-within",
			"hover",
			"focus",
			"focus-visible",
			"active",
			"enabled",
			"disabled",
			// The attribute and relational tests.
			"inert",
			"in-",
			"has-",
			"aria-",
			"data-",
			"nth-",
			"nth-last-",
			"nth-of-type-",
			"nth-last-of-type-",
			"supports-",
		],
	},
	{
		tier: "preference media",
		ranks: ["motion-safe", "motion-reduce", "contrast-more", "contrast-less"],
	},
	{ tier: "viewport width", ranks: "by length" },
	{ tier: "container width", ranks: "by length" },
	{
		tier: "environment media",
		ranks: [
			"portrait",
			"landscape",
			"ltr",
			"rtl",
			"dark",
			// `light` is RI's own — Tailwind has no such variant — so it takes the
			// place beside `dark` rather than one Tailwind gave to something else.
			"light",
			"starting",
			"print",
			"forced-colors",
			"inverted-colors",
			"pointer-none",
			"pointer-coarse",
			"pointer-fine",
			"any-pointer-none",
			"any-pointer-coarse",
			"any-pointer-fine",
			"noscript",
		],
	},
	{ tier: "unknown", ranks: "one place" },
] as const satisfies readonly VariantTier[];

/** The name of one of the {@link VARIANT_TIERS}. */
export type TierName = (typeof VARIANT_TIERS)[number]["tier"];

/** A name the table ranks: a fixed variant, or a family's prefix. */
export type RankedName = Extract<
	(typeof VARIANT_TIERS)[number]["ranks"],
	readonly string[]
>[number];

/** A tier's index in {@link VARIANT_TIERS}: its number, which is what the order compares. */
export function tierIndex(tier: TierName): number {
	return VARIANT_TIERS.findIndex((row) => row.tier === tier);
}

/** A ranked name's place: its tier's index, then its own index inside the tier. */
type Place = readonly [tier: number, rank: number];

/**
 * Each ranked name's place, read off the table once. Null prototype: a name
 * tested can be any string, and `constructor` must miss rather than find
 * `Object.prototype`'s.
 */
const PLACES: Readonly<Record<string, Place>> = Object.freeze(
	Object.assign(
		Object.create(null),
		Object.fromEntries(
			VARIANT_TIERS.flatMap(({ ranks }, tier) =>
				typeof ranks === "string"
					? []
					: ranks.map(
							(name: string, rank) => [name, Object.freeze([tier, rank] as const)] as const,
						),
			),
		),
	),
);

/** Whether the table ranks `name`, so a name read at run time — a fixed variant's key — can be placed. */
export function isRankedName(name: string): name is RankedName {
	return Object.hasOwn(PLACES, name);
}

/**
 * The place of a name the table ranks — a fixed variant, or the prefix of a
 * family every variant of which takes one place (`data-`) — as `[tier, rank]`:
 * `hover` is `[3, 19]`.
 */
export function rankedOrder(name: RankedName): Place {
	return PLACES[name];
}
