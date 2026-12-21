/**
 * Emission ↔ claim parity, machine-checked over the whole enumeration universe
 * and in both directions: the properties a built-in utility emits and the
 * properties ri() claims for that same class must be the same set.
 *
 * Both claim tables are generated from the resolvers — the statics and every
 * root's readings, by scripts/generate-claims.mjs — so they cannot drift on
 * their own. What is
 * still written by hand is what runs in the browser against classes the
 * generators never saw: the reading selectors (merge/resolve.ts, `readingOf`),
 * which decide which of a root's claims a class gets. This test is what holds
 * them to the resolvers over names the generators did not probe: a property
 * emitted and not claimed is a silent wrong merge, and a property claimed and
 * not emitted drops a class whose rule still applies — which is how
 * `ri("leading-6 text-[3px]")` came to return `text-[3px]` alone.
 *
 * The walk covers the enumeration plus every root spelled with each arbitrary
 * value shape (ARBITRARY_SHAPES), because the enumeration names one template
 * example per open-ended family — `border-(--c)` claiming border-width while it
 * emits border-color never appeared in it.
 *
 * The enumeration is the universe, and it is built from the resolvers' own
 * tables and value spaces alone (utilities/enumerate.ts), so a class no claim
 * names is still walked.
 *
 * Emitted → claimed, in order:
 *  1. A class that emits declarations must claim something. A null claim
 *     passes the class through, so `translate-8 translate-4` kept both and the
 *     stylesheet's rule order, not the class order, picked the winner.
 *  2. A claim covers its own property; `~family:prop` claims cover `prop`
 *     (the ~namespace only partitions merge keys, not CSS meaning).
 *  3. A claimed shorthand covers its OVERRIDES longhands — mergeUncached
 *     expands claims through OVERRIDES, so claiming `outline` claims
 *     outline-width/style/color too.
 *  4. An emitted shorthand is covered when every one of its OVERRIDES
 *     longhands is claimed (claiming all longhands is strictly more precise
 *     than claiming the shorthand, e.g. outline-hidden).
 *  5. A property the ledger's overrides drop for the class is covered.
 *
 * Claimed → emitted, in order:
 *  1. A claim of a property the class emits is covered.
 *  2. So is a claim of a longhand of a shorthand it emits — `outline-hidden`
 *     emits `outline` and claims the four sub-properties.
 *  3. So is a property the ledger's overrides add for the class, and any
 *     property of a reading a waiver lets claim wider than one probe emits.
 *
 * The ledger's entries (scripts/claims/ledgers.mjs) are the only exceptions,
 * and each carries its reason where it is written. What one allows is read off
 * the same function the generator writes the claim with (`allowanceOf`,
 * scripts/lib/claims.mjs), and the generator throws on one that no longer
 * changes a claim, so there is no ledger here to go stale.
 *
 * A class that emits nothing must claim nothing, or ri() drops the class that
 * styles the element in favour of one that compiles to no rule. That holds for
 * every enumerated name, positive and negative: the `-` spelling of a value
 * form with no negative (`-inset-auto`) is refused by the generated
 * NAMES_WITH_NO_NEGATIVE.
 *
 * On the arbitrary-shape sweep it holds for every family whose value TYPE
 * decides it: the color-only families read the resolver's own gate
 * (`arbitraryRole`), so `bg-[3px]` and `accent-[50%]` claim nothing, as
 * the rule they compile to does. What is left is in ARBITRARY_OVER_CLAIM_ROOTS:
 * families where only the resolver knows, which the merge layer cannot run.
 * Over-claiming for a class that emits nothing loses the class only when it is
 * the rightmost one, and closing the rest needs per-value resolver knowledge in
 * the browser chunk, which is what the generated tables exist to avoid.
 */

import { describe, expect } from "vitest";
import { PREFIX_LEDGER, STATIC_LEDGER } from "../../scripts/claims/ledgers.mjs";
import { allowanceOf } from "../../scripts/lib/claims.mjs";
import type { CompilationSnapshot } from "../../src/merge/snapshot.js";
import { prefixKey } from "../../src/merge/claim-codec.js";
import { OVERRIDES } from "../../src/merge/props.js";
import { readingOf } from "../../src/merge/resolve.js";
import { BUILTIN_STATIC_PROPS } from "../../src/merge/claim-tables.js";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import { ARBITRARY_TYPE_HINTS } from "../../src/vocabulary/arbitrary.js";
import { longestRoot, ROOTS } from "../../src/vocabulary/roots.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { claimsFor, snapshotOf } from "../helpers/engine/merge.js";
import { type Allowed, type Hit, holdRule } from "../helpers/checkout/policy.js";
import { rootClasses } from "../helpers/engine/roots.js";
import { rows } from "../helpers/kit/rows.js";
import { shippedDefaults, themeOf } from "../helpers/engine/theme.js";
import { claimedProperty, phantomClaim, readClass } from "./claim-reading.js";
import { TAILWIND_READS, TAILWIND_WIDTH } from "../vocabulary/tailwind-values.js";

/** What a class's claim may differ from its emission by (scripts/lib/claims.mjs, `allowanceOf`). */
type Allowance = ReturnType<typeof allowanceOf>;

const NO_ALLOWANCE: Allowance = allowanceOf([], "");

/**
 * An arbitrary value carrying a `/modifier`, one per value kind a family reads
 * differently: a length, a hinted length, an untyped custom property in both
 * spellings, a hinted color in both, and a named color.
 *
 * A modifier is an alpha, so it lands where the value is the family's color and
 * nowhere else — except on the shadow families, whose own value is a whole shadow
 * with a color of its own for the alpha to reach (see SHADOW_ALPHA_OVER_CLAIM).
 */
const MODIFIER_VALUE_SHAPES = [
	"[3px]/7",
	"[length:1px]/7",
	"[var(--x)]/50",
	"(--x)/50",
	"[color:red]/50",
	"(color:--x)/50",
	"[red]/50",
];

/**
 * Every value vocabulary/tailwind-values.ts records Tailwind 4.3.3's reading of,
 * per family: on a width-or-colour, value-or-colour or shadow family each one
 * decides which of the family's two properties a class writes. Swept here so
 * `ri()` is held to whichever the engine writes; vocabulary/value-types.test.ts
 * holds the engine to Tailwind. An inset shadow is in neither table: it is the
 * value `inset-shadow-[…]` is written with.
 */
const VALUE_COLUMNS = [
	...Object.keys({ ...TAILWIND_WIDTH, ...TAILWIND_READS }),
	"[inset_0_0_2px_#fff]",
];

/**
 * The spellings an arbitrary value takes, crossed with every prefix root. Each
 * type hint appears in both spellings, and an unhinted custom property in both
 * — the shapes the dual-mode families classify differently. `[red]` and
 * `[currentcolor]` are here because a bare color name is a color spelling that
 * matches no hex and no function, and it used to be the one no predicate saw.
 *
 * Three are hinted with a type that does not exist, in all three places a hint
 * can be written: both spellings, and a value carrying a `/modifier`, which keeps
 * its hint where the other two have it stripped. Every root must emit nothing and
 * claim nothing for them, which is what the walk below asserts for every shape —
 * `border-[foo:bar]` used to emit `border-width: foo:bar` and claim it, and
 * `scrollbar-thumb-[foo:bar]` claimed a color it never set.
 *
 * MODIFIER_VALUE_SHAPES crosses the same value kinds with a `/modifier`, and the
 * last three close over no value at all. Both were spellings of the same defect,
 * found one round after the other because no shape here carried a modifier and
 * none was empty: `p-[3px]/7` claimed `padding` on 304 of these roots and
 * `text-[]` claimed `color` on 316, each compiling to no rule, so
 * `ri("p-4 p-[3px]/7")` and `ri("text-red-500 text-[]")` returned the class that
 * styles nothing. They are swept here rather than pinned per family so a fourth
 * spelling cannot appear.
 */
const ARBITRARY_SHAPES = [
	...new Set([
		"[3px]",
		"[50%]",
		"[red]",
		"[currentcolor]",
		"[#fff]",
		"[rgb(0_0_0)]",
		"[var(--x)]",
		"(--x)",
		...VALUE_COLUMNS,
		...[...ARBITRARY_TYPE_HINTS].flatMap((hint) => [`[${hint}:var(--x)]`, `(${hint}:--x)`]),
		"[foo:bar]",
		"(foo:--x)",
		"[foo:bar]/50",
		...MODIFIER_VALUE_SHAPES,
		"[]",
		"()",
		"(--)",
	]),
];
const ARBITRARY_NAMES = rootClasses(ARBITRARY_SHAPES);

/**
 * `<root>/<modifier>` — a modifier with no value in front of it — crossed with
 * every prefix root. Three modifiers, because what one may be is the root's own
 * business: an alpha, a gradient's interpolation method, an arbitrary value.
 *
 * Only six roots have such a form at all (vocabulary/roots.ts). For every
 * other one both layers must answer nothing, and this is what holds them to it:
 * the prefix loop used to hand the name down to a *shorter* prefix, so
 * `gap-x/20` claimed `gap` and `inset-ring/20` claimed `inset` while compiling
 * to no rule, and `ri("gap-4 gap-x/20")` kept only the class that styles
 * nothing.
 */
const MODIFIER_SHAPES = ["/20", "/oklab", "/[3px]"];
const MODIFIER_NAMES = ROOTS.flatMap((root) => MODIFIER_SHAPES.map((shape) => `${root}${shape}`));

/**
 * The four shadow families crossed with the modifier-bearing values that carry no
 * color for the alpha to reach.
 *
 * A shadow's own value is a whole shadow, so unlike a width or a radius it does
 * take an alpha: the engine tints the color slot inside the value, which is why
 * `shadow-[0_1px_2px_red]/50` compiles and is claimed. Whether a given value has
 * such a slot is the shadow grammar's answer, not the value type's —
 * `withShadowColorSlotLayers` finds one where the layer holds a color function, a
 * hex, or two offsets it can append `currentColor` after (utilities/effects/shadow-layer.ts) —
 * and `createThemeSnapshot` takes a theme, not a class list, so the prefix layer
 * cannot run it. It over-approximates to the family's own claim instead, the way
 * `text-red-500` is claimed in a theme that declares no `red`.
 *
 * Closing it needs the layer walk in the browser-shipped merge runtime, which is
 * the trade E1 already measured once for CSS_NAMED_COLORS; the values it would
 * buy are `box-shadow: 3px` and friends, which no browser renders either way.
 */
const SHADOW_ALPHA_OVER_CLAIM: readonly Allowed[] = [
	"shadow",
	"inset-shadow",
	"text-shadow",
	"drop-shadow",
].flatMap((root) =>
	["[3px]/7", "[length:1px]/7", "[var(--x)]/50", "(--x)/50"].map((shape) => ({
		where: `${root}-${shape}`,
		why: "whether a shadow value has a colour slot is the shadow grammar's answer, which the browser merge cannot run",
	})),
);

/**
 * The names whose `/modifier` the root's generator refuses, so the class emits
 * nothing while the claim — which cannot read a modifier — still names a property.
 *
 * Listed per name rather than per root, because a root's answer differs per
 * modifier: `20` is an alpha and no CSS custom ident, `oklab` is an ident and no
 * alpha. Same category as ARBITRARY_OVER_CLAIM_ROOTS, and self-cleaning the same
 * way — a name that stops over-claiming fails as a stale entry (`holdRule`).
 */
const MODIFIER_OVER_CLAIM: readonly Allowed[] = [
	...["@anchor/20", "@anchor-to/20", "@container/20", "@container/[3px]"].map((where) => ({
		where,
		why: "the root's generator refuses this `/modifier`, which a claim cannot read",
	})),
	// A theme thing, not a value thing: the same approximation `text-red-500`
	// gets in a theme that defines no `red`.
	...["shadow/20", "shadow/oklab"].map((where) => ({
		where,
		why: "neither theme declares a `@shadow` DEFAULT, so the bare form has no shadow to tint",
	})),
	{
		where: "shadow/[3px]",
		why: "the modifier is read as the default shadow's alpha, never as a value: it used to be `box-shadow: 3px`, compiled",
	},
	...SHADOW_ALPHA_OVER_CLAIM,
];
/**
 * The roots whose arbitrary shapes still claim a property the engine emits no
 * rule for. Every one is a family where the value's TYPE does not decide — only
 * the resolver knows — so `ri()`, which cannot run one, claims the reading's
 * properties and over-approximates:
 *
 * - **`*-fluid` spacing and `text-fluid`, `fluid`** — the value names an
 *   `@fluid` range, so no arbitrary value is one.
 * - **the enter/exit effects** (`fade-in`, `zoom-*`, `spin-*`, `blur-in/out`)
 *   — their value space is a number or a keyword, with no arbitrary spelling
 *   at all.
 * - **keyword families with a value reading** (`break-before/after/inside`,
 *   `animate-ease`).
 *
 * A root whose every class is a static claims nothing for a value at all now
 * that its claims are the probes' (`stroke-cap`, `paint`, `vector`), and so do
 * the roots whose one value is spelled after a `/` (`@container/main`). A
 * `color:` hint on a root that reads no colour claims nothing either: whether a
 * root reads one is its row's to say, and both layers read the generated list
 * (vocabulary/roots.ts, `takesHint`).
 *
 * The first bullet is a whole family, so its roots are read off ROOTS rather
 * than listed: a fluid root added to the vocabulary joins its family here with
 * no edit. The rest are listed one by one.
 *
 * Self-cleaning in both directions (`holdRule`): a root that stops
 * over-claiming fails as a stale entry, and a root that starts as a hit no
 * entry covers.
 */
const ARBITRARY_OVER_CLAIM_ROOTS: readonly Allowed[] = [
	...ROOTS.filter((root) => root === "fluid" || root.endsWith("-fluid")).map((where) => ({
		where,
		why: "the value names an `@fluid` range, so no arbitrary value is one",
	})),
	{ where: "animate-ease", why: "a keyword family with a value reading" },
	...[
		"blur-in",
		"blur-out",
		"fade-in",
		"fade-out",
		"spin-in",
		"spin-out",
		"zoom-in",
		"zoom-out",
	].map((where) => ({
		where,
		why: "an enter/exit effect: its value is a number or a keyword, with no arbitrary spelling",
	})),
];

const customTheme = themeOf(`
${BRAND_COLOR}@utility card { background: red; padding: 1rem; }
@utility glow-* { box-shadow: 0 0 8px; }
`);

/**
 * What the ledger allows a class's claim: a static's own entries, or its root's
 * for the reading `ri()` takes its value as. An entry describes a family, not a
 * sign — `-scale-50` writes the axis slots `scale-50` does — so it is looked up
 * by the unsigned name.
 */
function allowanceFor(name: string, snapshot: CompilationSnapshot): Allowance {
	const unsigned = name.startsWith("-") ? name.slice(1) : name;
	if (BUILTIN_STATIC_PROPS[unsigned] !== undefined) {
		return allowanceOf(STATIC_LEDGER, unsigned);
	}
	const root = longestRoot(unsigned);
	const reading = root === null ? null : readingOf(unsigned, root, snapshot);
	if (root === null || reading === null) return NO_ALLOWANCE;
	return allowanceOf(PREFIX_LEDGER, prefixKey(root, reading));
}

/**
 * What an emitting class's claim leaves out, each way round — the rules in this
 * file's header: the emitted properties no claim covers, and the claimed ones
 * the class does not emit. `emitted` is in emission order, repeats kept.
 */
function claimCoverage(
	emitted: readonly string[],
	claims: readonly string[],
	allowance: Allowance,
): { readonly unclaimed: string[]; readonly overClaimed: string[] } {
	// Emitted → claimed, rules 2 and 3: the claimed properties and the longhands
	// OVERRIDES expands them to (it is already the transitive closure).
	const claimed = new Set<string>();
	for (const claim of claims) {
		const property = claimedProperty(claim);
		claimed.add(property);
		for (const longhand of OVERRIDES[property] ?? []) claimed.add(longhand);
	}
	const unclaimed = emitted.filter(
		(property) =>
			!claimed.has(property) &&
			// Rule 4: an emitted shorthand whose longhands are all claimed.
			!OVERRIDES[property]?.every((longhand) => claimed.has(longhand)) &&
			// Rule 5: a property the overrides drop for this class.
			!allowance.drops(property),
	);
	const overClaimed = claims.map(claimedProperty).filter(
		(property) =>
			// Claimed → emitted, rule 1: a property the class emits.
			!emitted.includes(property) &&
			// Rule 2: a longhand of a shorthand the class emits.
			!emitted.some((shorthand) => OVERRIDES[shorthand]?.includes(property)) &&
			// Rule 3: a property the overrides add for this class, or claim wider for.
			!allowance.adds(property) &&
			!allowance.over,
	);
	return { unclaimed, overClaimed };
}

const ARBITRARY_NAME_SET = new Set(ARBITRARY_NAMES);
const OVER_CLAIM_ROOT_SET = new Set(ARBITRARY_OVER_CLAIM_ROOTS.map(({ where }) => where));

/**
 * Where a class that compiles to nothing and still claims is ledgered: its
 * root, for a name of the arbitrary sweep whose root is a row of
 * ARBITRARY_OVER_CLAIM_ROOTS, and the name itself otherwise — a row of
 * MODIFIER_OVER_CLAIM, or a claim nothing excuses. A sweep name's shapes are
 * its only `-[` or `-(`, so the root is what comes before the first:
 * `rounded-tl-[3px]` → `rounded-tl`.
 */
function overClaimKey(name: string): string {
	if (ARBITRARY_NAME_SET.has(name)) {
		const root = name.slice(0, name.search(/-[[(]/));
		if (OVER_CLAIM_ROOT_SET.has(root)) return root;
	}
	return name;
}

describe("emitted declaration properties and resolveProps() claims are the same set", () => {
	rows({ "default theme": shippedDefaults(), "custom theme": customTheme }, (_label, theme) => {
		const snapshot = snapshotOf(theme);
		const resolveProps = claimsFor(theme);
		const { classes, templates } = enumerateClassNames(theme);
		// The open-ended families are represented by their template examples and
		// by every arbitrary shape; every enumerated class in its `-` spelling too
		// — the merge and the resolver read the same sign table, and this is what
		// holds them to it.
		const names = [
			...classes.map((c) => c.name),
			...templates.map((t) => t.example),
			...ARBITRARY_NAMES,
			...MODIFIER_NAMES,
			...classes.map((c) => `-${c.name}`),
		];

		const unclaimed: string[] = [];
		const overClaimed: string[] = [];
		const phantomClaims: Hit[] = [];
		let checked = 0;

		for (const name of names) {
			// Probe warnings are expected for over-approximated candidates; the
			// helper collects them rather than letting them reach the console.
			const read = readClass(name, theme, resolveProps);
			const { emits: emitted, claims } = read;
			// A class that compiles to nothing must claim nothing, or ri() drops the
			// class that styles the element in favour of one that does not — unless
			// a ledger row says why this one cannot be told apart.
			const phantom = phantomClaim(name, read);
			if (phantom !== null) phantomClaims.push({ where: overClaimKey(name), text: phantom });
			if (emitted.length === 0) continue;
			checked++;
			const coverage = claimCoverage(emitted, claims, allowanceFor(name, snapshot));
			for (const property of coverage.unclaimed) {
				unclaimed.push(`${name} emits ${property}, claims [${claims.join(", ")}]`);
			}
			for (const property of coverage.overClaimed) {
				overClaimed.push(`${name} claims ${property}, emits [${[...new Set(emitted)].join(", ")}]`);
			}
		}

		expect(
			unclaimed,
			"every emitted declaration property must be claimed (or dropped by an override)",
		).toEqual([]);
		expect(overClaimed, "every claimed property must be emitted (or added by an override)").toEqual(
			[],
		);
		// Self-cleaning the other way too: a ledgered row that has stopped
		// over-claiming has to leave the list, or it hides the next regression.
		holdRule(
			phantomClaims,
			{ allowed: [...ARBITRARY_OVER_CLAIM_ROOTS, ...MODIFIER_OVER_CLAIM] },
			"a class that compiles to nothing must claim nothing",
		);
		// The walk must stay meaningful — a broken enumeration or an all-null
		// resolver would otherwise pass vacuously.
		expect(checked).toBeGreaterThan(3000);
	});
});
