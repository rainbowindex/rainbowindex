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

import { describe, expect, test } from "vitest";
import { PREFIX_LEDGER, STATIC_LEDGER } from "../../scripts/claims/ledgers.mjs";
import { allowanceOf } from "../../scripts/lib/claims.mjs";
import type { CompilationSnapshot } from "../../src/merge/snapshot.js";
import { prefixKey } from "../../src/merge/claim-codec.js";
import { OVERRIDES } from "../../src/merge/props.js";
import { readingOf } from "../../src/merge/resolve.js";
import { BUILTIN_STATIC_PROPS, NAMES_WITH_NO_NEGATIVE } from "../../src/merge/claim-tables.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import { ARBITRARY_TYPE_HINTS } from "../../src/vocabulary/arbitrary.js";
import { longestRoot, ROOTS } from "../../src/vocabulary/roots.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { claimsFor, snapshotOf } from "../helpers/merge.js";
import { type Allowed, type Hit, holdRule } from "../helpers/policy.js";
import { resolveClass } from "../helpers/resolve.js";
import { defaultTheme, readTheme, themeOf } from "../helpers/theme.js";

/** What a class's claim may differ from its emission by (scripts/lib/claims.mjs, `allowanceOf`). */
type Allowance = ReturnType<typeof allowanceOf>;

/**
 * The CSS property a claim names: the claim itself, or what follows its
 * `~family:` namespace, which partitions the merge key and is no part of the
 * property (`namespacedClaim`, merge/claim-codec.ts).
 */
const claimedProperty = (claim: string): string => claim.replace(/^~[^:]*:/, "");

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
 * The values vocabulary/value-types.test.ts holds the engine to, recorded from
 * Tailwind 4.3.3 per family: on a width-or-colour, value-or-colour or shadow
 * family each one decides which of the family's two properties a class writes.
 * Swept here so `ri()` is held to whichever the engine writes; that file holds
 * the engine to Tailwind.
 */
const VALUE_COLUMNS = [
	"[2]",
	"[1.5]",
	"[0]",
	"[2px]",
	"[.5px]",
	"[1px_2px]",
	"[2px_thin]",
	"[thin]",
	"[calc(1px*2)]",
	"[min(1px,2px)]",
	"[10deg]",
	"[url(/a.png)]",
	"[transparent]",
	"[tomato]",
	"[canvas]",
	"[rgb(calc(255*1)_0_0)]",
	"[light-dark(white,black)]",
	"[1px_solid_red]",
	"[0_0_2px_#fff]",
	"[0_0_2px_red]",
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
const ARBITRARY_NAMES = ROOTS.flatMap((root) =>
	ARBITRARY_SHAPES.map((shape) => `${root}-${shape}`),
);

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
	test.each([
		["default", defaultTheme()],
		["custom", customTheme],
	] as const)("%s theme", (_label, theme) => {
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
			const emitted = resolveClass(name, theme).order;
			const claims = resolveProps(name);
			if (emitted.length === 0) {
				// A class that compiles to nothing must claim nothing, or ri() drops
				// the class that styles the element in favour of one that does not —
				// unless a ledger row says why this one cannot be told apart.
				if (claims.length > 0) {
					phantomClaims.push({
						where: overClaimKey(name),
						text: `${name} emits nothing, claims [${claims.join(", ")}]`,
					});
				}
				continue;
			}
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

// ---------------------------------------------------------------------------
// The divergences that are left, each pinned to the shape that causes it
// ---------------------------------------------------------------------------

/**
 * `ri()` claims from a theme snapshot, which carries the properties each custom
 * utility declares and not the classes it was asked about. Two shapes are
 * outside what that can answer, and both are pinned here rather than left to be
 * rediscovered: the row fails as soon as the shape stops matching, so closing
 * either one deletes its row instead of leaving a stale comment behind.
 *
 * A third was reported and does not exist: a custom functional root over one of
 * the NAMES_WITH_NO_NEGATIVE value forms (`@utility order-*` with
 * `-order-first`) was thought to emit the custom body while claiming nothing.
 * The engine's sign gate runs before any custom utility — `acceptsNegative`
 * reads the built-in table, and a root a project names `order-*` is still that
 * root — so the class emits nothing and claims nothing. The sweep below holds
 * that, and the one after it holds the shape that *was* real: a custom STATIC
 * over one of those names, whose claim used to follow the sign into a class
 * that compiles to no rule at all.
 *
 * Writing the sign into the declared name is the one way to give such a class a
 * meaning (`@utility -order-first { … }`), and then both sides read that body;
 * __tests__/utilities/custom-utility/definition.test.ts ("a @utility name can
 * carry the sign") holds it.
 */
interface Divergence {
	name: string;
	css: string;
	cls: string;
	/** The properties the engine emits, in order. */
	emits: string[];
	/** The properties ri() claims. */
	claims: string[];
	reason: string;
}

const KNOWN_DIVERGENCES: readonly Divergence[] = [
	{
		name: "a modifier on a custom static the built-in also answers",
		css: "@utility text-lg { color: red; }\n@text { lg: 1.125rem, 1.5; }",
		cls: "text-lg/7",
		emits: ["font-size", "line-height"],
		claims: ["color"],
		reason:
			"a modifier on a custom utility is an alpha, and it applies only where the body carries a colour slot — `@utility text-lg { color: red }` has none, so the engine refuses the modifier and the class falls through to the built-in size. The claim is the custom utility's, because the snapshot carries the properties a body declares and not the values that decide whether an alpha lands. Closing it needs a per-utility 'takes an alpha' bit in the snapshot, which is a format change; the strip itself is what makes `inset-shadow-sm/50` conflict with its own size, so it stays",
	},
	{
		name: "a value the built-ins decline under a nested-only functional root",
		css: "@utility flex-* { &:hover { gap: var(--value); } }",
		cls: "flex-zzz",
		emits: [],
		claims: ["flex"],
		reason:
			"the defer gate is per-root, not per-value: the root declares nothing at the root, so the class keeps the built-in family's claim — right for `flex-2`, which still emits `flex: 2` under the hover block, and an over-claim for `flex-zzz`, which the built-ins decline. `createThemeSnapshot` takes a theme, not a class list, so a per-value answer is not available to it; it is the same approximation `text-red-500` already gets in a theme with no `red`",
	},
];

/**
 * The theme `css` declares, whose utilities take a built-in's name on purpose:
 * RI-1032, which says a body replaces the built-in's, is the one thing reading
 * it may report. A body with only nested rules defers instead, and says nothing.
 */
function replacing(css: string): ResolvedTheme {
	const { theme, codes } = readTheme(css);
	expect(
		codes.filter((code) => code !== "RI-1032"),
		css,
	).toEqual([]);
	return theme;
}

describe("known engine ↔ ri() divergences", () => {
	test.each(KNOWN_DIVERGENCES.map((row) => [row.name, row] as const))("%s", (_name, row) => {
		const theme = replacing(row.css);
		expect(resolveClass(row.cls, theme).order).toEqual(row.emits);
		expect(claimsFor(theme)(row.cls)).toEqual(row.claims);
		// The row exists because the two differ. When they stop differing the
		// divergence is closed and the row has to go.
		expect(row.claims).not.toEqual(row.emits);
	});

	test("a custom body of nothing but custom properties claims what it declares", () => {
		// The `--*` filter on the root info is for a body that declares one BESIDE a
		// real property: the preset's `inset-shadow-sm` writes `--ri-inset-shadow`
		// and `box-shadow`, and only `box-shadow` is the claim. A body with nothing
		// but custom properties has no such property, and reading it as declaring
		// nothing registered the root as a deferring one — `bottom-4` emitted
		// `--probe` while `ri()` claimed the built-in `inset-block-end`, which is a
		// property claimed and not emitted, so a class beside it was dropped over a
		// rule that never set it.
		const theme = replacing("@utility bottom-* { --probe: var(--value); }");
		const resolveProps = claimsFor(theme);
		for (const cls of ["bottom-4", "bottom-zzz"]) {
			expect(resolveClass(cls, theme).order, cls).toEqual(["--probe"]);
			expect(resolveProps(cls), cls).toEqual(["--probe"]);
		}
		// A keyword of the built-in family is a whole name the functional root
		// cannot take, so the built-in answers it on both sides.
		for (const cls of ["bottom-auto", "bottom-full"]) {
			expect(resolveClass(cls, theme).order, cls).toEqual(["inset-block-end"]);
			expect(resolveProps(cls), cls).toEqual(["inset-block-end"]);
		}
		// One real property beside them and the real property decides alone, which
		// is the case the filter exists for.
		const resolveWithReal = claimsFor(
			replacing("@utility bottom-* { --probe: var(--value); inset-block-end: var(--value); }"),
		);
		expect(resolveWithReal("bottom-4")).toEqual(["inset-block-end"]);
		expect(resolveWithReal("bottom-auto")).toEqual(["inset-block-end"]);
	});

	test("a custom functional root gives no negative value form a meaning", () => {
		// NAMES_WITH_NO_NEGATIVE, each under a custom functional root over its own
		// family: the engine refuses the sign before the custom lookup, so both
		// sides answer nothing and there is nothing to diverge.
		const names = [...NAMES_WITH_NO_NEGATIVE];
		expect(names.length).toBeGreaterThan(20);
		const roots = [...new Set(names.map((name) => name.slice(0, name.lastIndexOf("-"))))];
		const theme = replacing(
			roots.map((root) => `@utility ${root}-* { gap: var(--value); }`).join("\n"),
		);
		const resolveProps = claimsFor(theme);
		const wrong: string[] = [];
		for (const name of names) {
			const cls = `-${name}`;
			const emits = resolveClass(cls, theme).order.length > 0;
			const claims = resolveProps(cls);
			if (emits || claims.length > 0) {
				wrong.push(`${cls} emits=${emits} claims=${claims.join(",")}`);
			}
		}
		expect(wrong).toEqual([]);
	});

	test.each([
		["nested-only", "{ &:hover { color: red; } }"],
		["root-declaring", "{ outline: 0; }"],
		["custom-properties-only", "{ --probe: 1; }"],
	])(
		"a custom static over a no-negative name claims what its `-` spelling emits (%s body)",
		(_label, body) => {
			// The shape that was real. A nested-only body leaves the built-in rule
			// standing under it — `inset: auto` under `inset-auto`, and nothing at all
			// under `-inset-auto`, because `auto` has no sign. Registered as the
			// properties resolving the utility's own name gives, the claim followed
			// the sign into the class that emits nothing, and
			// `ri("inset-4 -inset-auto")` returned `-inset-auto` alone.
			const names = [...NAMES_WITH_NO_NEGATIVE];
			expect(names.length).toBeGreaterThan(20);
			const wrong: string[] = [];
			for (const name of names) {
				const theme = replacing(`@utility ${name} ${body}`);
				const resolveProps = claimsFor(theme);
				for (const cls of [name, `-${name}`]) {
					const emits = resolveClass(cls, theme).order;
					const claims = resolveProps(cls);
					// Only the direction that loses a live class is asserted here: a class
					// that emits nothing must claim nothing. What a class that DOES emit
					// claims is the built-in's own claim, ledgered by the walk above.
					if (emits.length === 0 && claims.length > 0) {
						wrong.push(`${cls} emits nothing, claims [${claims.join(", ")}]`);
					}
				}
			}
			expect(wrong).toEqual([]);
		},
	);
});
