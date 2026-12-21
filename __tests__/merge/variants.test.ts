/**
 * A class's variants are the namespace its claims live in (merge/variants.ts):
 * the same utility under another stack is another claim, and two stacks that
 * style the same element are one namespace whatever order they are written in.
 */

import { expect, test } from "vitest";
import { resolveVariant } from "../../src/cascade/variants.js";
import { listVariants } from "../../src/cascade/variants/listing.js";
import { applyVariantWrappers } from "../../src/cascade/wrappers.js";
import { FIXED_VARIANTS } from "../../src/cascade/variants/fixed.js";
import { PSEUDO_ELEMENT_VARIANT_NAMES } from "../../src/vocabulary/pseudo-elements.js";
import { type Merge, merges, overTheWire, riFor, snapshotOf } from "../helpers/engine/merge.js";
import { shippedDefaults } from "../helpers/engine/theme.js";

const ri = riFor();

const STACKS: readonly (readonly [rule: string, merges: readonly Merge[]])[] = [
	[
		"a stack is a namespace of its own",
		[
			["p-4 hover:p-4", "p-4 hover:p-4"],
			["hover:p-4 hover:p-8", "hover:p-8"],
			["sm:p-4 md:p-4", "sm:p-4 md:p-4"],
			["sm:hover:p-4 sm:hover:p-8", "sm:hover:p-8"],
			["hover:px-2 hover:p-4", "hover:p-4"],
			["hover:bg-blue-500 focus:bg-blue-700", "hover:bg-blue-500 focus:bg-blue-700"],
			[["p-2 sm:p-4 md:p-6", "p-4 sm:p-8"], "md:p-6 p-4 sm:p-8"],
			[["sm:hover:p-4", "sm:focus:p-2"], "sm:hover:p-4 sm:focus:p-2"],
			[["sm:p-4", "hover:p-2"], "sm:p-4 hover:p-2"],
		],
	],
	[
		"a stack written in another order is the same namespace",
		[
			[["sm:hover:p-4", "hover:sm:p-2"], "hover:sm:p-2"],
			[["hover:sm:p-2", "sm:hover:p-4"], "sm:hover:p-4"],
			[["dark:sm:hover:p-4", "hover:dark:sm:p-2"], "hover:dark:sm:p-2"],
			// A colon inside a bracket separates no variant.
			[["data-[state=open]:p-4", "data-[state=open]:p-2"], "data-[state=open]:p-2"],
			[["data-[a:b]:p-4", "data-[a:b]:p-2"], "data-[a:b]:p-2"],
		],
	],
	[
		"an arbitrary variant keeps its place only where its selector moves the rule",
		[
			// Same element, same specificity: keeping both left the winner to the
			// stylesheet's own rule order, which is the class written first.
			["hover:[.active]:p-4 [.active]:hover:p-2", "[.active]:hover:p-2"],
			["[.dark_&]:hover:p-4 hover:[.dark_&]:p-2", "hover:[.dark_&]:p-2"],
			["[&:hover]:sm:p-4 sm:[&:hover]:p-2", "sm:[&:hover]:p-2"],
			[
				"[@media(width>=1px)]:hover:p-4 hover:[@media(width>=1px)]:p-2",
				"hover:[@media(width>=1px)]:p-2",
			],
			// A combinator, a descendant or a pseudo-element moves the rule off the
			// element, so the order is kept.
			["hover:[&>p]:p-4 [&>p]:hover:p-2", "hover:[&>p]:p-4 [&>p]:hover:p-2"],
			["hover:[&_a]:p-4 [&_a]:hover:p-2", "hover:[&_a]:p-4 [&_a]:hover:p-2"],
			["hover:[>div]:p-4 [>div]:hover:p-2", "hover:[>div]:p-4 [>div]:hover:p-2"],
			[
				"hover:[&::before]:p-4 [&::before]:hover:p-2",
				"hover:[&::before]:p-4 [&::before]:hover:p-2",
			],
			// A combinator inside parentheses is no move: `:has(>img)` still tests
			// the element itself.
			["hover:[&:has(>img)]:p-4 [&:has(>img)]:hover:p-2", "[&:has(>img)]:hover:p-2"],
			// Read off the selector the cascade writes, through its reader: an `&`
			// inside parentheses is still the element, so `:is(&>*)` is a child, and
			// a list moves the rule when any branch does. The merge read only the
			// last top-level `&`, and merged both.
			["hover:[:is(&>*)]:p-4 [:is(&>*)]:hover:p-2", "hover:[:is(&>*)]:p-4 [:is(&>*)]:hover:p-2"],
			[
				"hover:[&_p,&:hover]:p-4 [&_p,&:hover]:hover:p-2",
				"hover:[&_p,&:hover]:p-4 [&_p,&:hover]:hover:p-2",
			],
			["hover:[&:hover,&:focus]:p-4 [&:hover,&:focus]:hover:p-2", "[&:hover,&:focus]:hover:p-2"],
		],
	],
	[
		"an order-sensitive variant keeps its place, since reordering it styles another element",
		[
			// `>p a` versus `a>p`.
			["[&>p]:[&_a]:p-2 [&_a]:[&>p]:p-4", "[&>p]:[&_a]:p-2 [&_a]:[&>p]:p-4"],
			// A hovered child versus a child of a hovered element.
			["*:hover:p-2 hover:*:p-4", "*:hover:p-2 hover:*:p-4"],
			// `:hover::before` versus `::before:hover`.
			["hover:before:p-2 before:hover:p-4", "hover:before:p-2 before:hover:p-4"],
			[
				"hover:details-content:p-2 details-content:hover:p-4",
				"hover:details-content:p-2 details-content:hover:p-4",
			],
			// The variants between order-sensitive ones still sort.
			["sm:*:hover:focus:p-2 sm:*:focus:hover:p-4", "sm:*:focus:hover:p-4"],
			["dark:sm:before:p-2 sm:dark:before:p-4", "sm:dark:before:p-4"],
			["[&>p]:sm:hover:p-2 [&>p]:hover:sm:p-4", "[&>p]:hover:sm:p-4"],
		],
	],
];

/** `@custom` variants: three that move the rule off the element, and one list of states on it. */
const CUSTOM_VARIANTS = `
	@custom kids (& > *);
	@custom glyph (&::before);
	@custom hocus (&:hover, &:focus);
	@custom wide { @media (width >= 90rem) { & > * { @slot; } } }
`;

merges(
	{
		...Object.fromEntries(STACKS),
		"a @custom variant that moves the rule keeps its place, as `*` does": {
			theme: CUSTOM_VARIANTS,
			rows: [
				...["kids", "glyph", "wide"].map(
					(moving): Merge => [
						[`${moving}:hover:p-2`, `hover:${moving}:p-4`],
						`${moving}:hover:p-2 hover:${moving}:p-4`,
					],
				),
				[["hocus:sm:p-2", "sm:hocus:p-4"], "sm:hocus:p-4"],
			],
		},
	},
	ri,
);

test("two orders share a namespace only where the engine styles the same element", () => {
	const theme = shippedDefaults();
	const variants = [
		...listVariants(theme)
			.filter((v) => v.kind !== "pattern")
			.map((v) => v.name),
		"group-hover",
		"peer-focus",
		"in-[.card]",
		"has-[img]",
		"not-hover",
		"data-[state=open]",
		"aria-checked",
		"nth-3",
		"supports-[display:grid]",
		"min-[600px]",
		"[&>p]",
		"[&_a]",
		"[>div]",
		"[.active]",
		"[.dark_&]",
		"[@media(width>=1px)]",
	];
	/**
	 * The rule's last compound is still `.x` itself, not a child or a
	 * pseudo-element. Read off the selector here, on purpose: this is a check of
	 * what the merge decides, independent of the merge's own reader.
	 */
	const stylesSameElement = (selector: string): boolean => {
		let flat = selector;
		for (let prev = ""; prev !== flat; ) {
			prev = flat;
			flat = flat.replace(/\([^()]*\)/g, "{}").replace(/\[[^[\]]*\]/g, "{}");
		}
		const last = flat.split(/\s*[\s>+~]\s*/).at(-1) ?? "";
		return last.startsWith(".x") && !last.includes("::");
	};
	const unsound: string[] = [];
	const missed: string[] = [];
	for (const variant of variants) {
		if (variant === "hover") continue;
		const wrapper = resolveVariant(variant, theme);
		expect(wrapper, variant).not.toBeNull();
		if (wrapper === null) continue;
		const sameElement = applyVariantWrappers(".x", [wrapper]).every((applied) =>
			stylesSameElement(applied.selector),
		);
		const shared = ri(`${variant}:hover:p-2`, `hover:${variant}:p-4`) === `hover:${variant}:p-4`;
		if (shared && !sameElement) unsound.push(variant);
		// Arbitrary variants included: `[…]` carries its whole selector in its
		// name, so the merge reads the same four shapes resolveArbitraryVariant
		// builds. Freezing every one kept `hover:[.active]:p-4` beside
		// `[.active]:hover:p-2` — same element, same specificity — and let the
		// stylesheet's rule order pick the winner.
		if (!shared && sameElement) missed.push(variant);
	}
	expect(unsound, "merged across orders that style different elements").toEqual([]);
	expect(missed, "kept apart although both orders style the same element").toEqual([]);
});

test("the merge's pseudo-element list is the engine's", () => {
	// merge/variants.ts ships to the browser and cannot read the engine, so the
	// names are the vocabulary's (vocabulary/pseudo-elements.ts), and the engine
	// builds its pseudo-element rows from that list (cascade/variants/fixed.ts).
	// The two are one list or the merge sorts a pseudo-element as if it
	// commuted. The rows built from the list hold by construction; what this
	// catches is a pseudo-element the engine gains beside them, which the merge
	// would never hear of.
	const engine = Object.entries(FIXED_VARIANTS)
		.filter(([, variant]) => variant.kind === "pseudo-element")
		.map(([name]) => name);
	expect([...PSEUDO_ELEMENT_VARIANT_NAMES]).toEqual(engine);
});

test("the names of the @custom variants that move the rule survive the wire", () => {
	// Or a client merges them as if they commuted.
	expect([...overTheWire(snapshotOf(CUSTOM_VARIANTS)).movingVariants].sort()).toEqual([
		"glyph",
		"kids",
		"wide",
	]);
});
