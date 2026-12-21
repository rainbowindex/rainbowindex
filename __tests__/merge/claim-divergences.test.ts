/**
 * Where a class's claim and its emission are allowed to differ, each pinned to
 * the shape that causes it, and the shapes that were thought to differ and do
 * not. merge-parity-props.test.ts sweeps the whole class universe for the rule
 * itself; this suite holds the cases a sweep over the shipped surface cannot
 * reach: a project's own utility over a built-in name, and the alpha slot a
 * shadow's `/modifier` adds.
 *
 * `ri()` claims from a theme snapshot, which carries the properties each custom
 * utility declares and not the classes it was asked about. Two shapes are
 * outside what that can answer, and both are rows of KNOWN_DIVERGENCES: a row
 * fails as soon as its shape stops matching, so closing either one deletes its
 * row instead of leaving a stale comment behind.
 *
 * Which project utility answers a class is not one of them: the engine and
 * `ri()` read one matcher (vocabulary/custom-match.ts), and the shapes a copy of
 * it once answered differently are pinned below as agreements.
 *
 * A third was reported and does not exist: a custom functional root over one of
 * the NAMES_WITH_NO_NEGATIVE value forms (`@utility order-*` with
 * `-order-first`) was thought to emit the custom body while claiming nothing.
 * The engine's sign gate runs before any custom root — `acceptsNegative` reads
 * the built-in table, and a root a project names `order-*` is still that root —
 * so the class emits nothing and claims nothing. The no-negative sweep holds
 * that under every utility a project can write over such a name.
 *
 * A static that declares at its root replaces the built-in, and its body answers
 * the `-` spelling as well. Writing the sign into the declared name
 * (`@utility -order-first { … }`) gives the signed class a body of its own, and
 * both sides read that body; __tests__/utilities/custom-utility/definition.test.ts
 * ("a @utility name can carry the sign") holds it.
 */

import { describe, expect, test } from "vitest";
import { NAMES_WITH_NO_NEGATIVE } from "../../src/merge/claim-tables.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { claimsFor } from "../helpers/engine/merge.js";
import { rows } from "../helpers/kit/rows.js";
import { presetTheme } from "../helpers/engine/shipped-styles.js";
import { readTheme } from "../helpers/engine/theme.js";
import { phantomClaim, readClass } from "./claim-reading.js";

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

/** A divergence: the theme that causes it, the class, and what each side answers for it. */
interface Divergence {
	readonly css: string;
	readonly cls: string;
	/** The properties the engine emits, in order. */
	readonly emits: readonly string[];
	/** The properties ri() claims. */
	readonly claims: readonly string[];
	readonly reason: string;
}

const KNOWN_DIVERGENCES: Readonly<Record<string, Divergence>> = {
	"a modifier on a custom static the built-in also answers": {
		css: "@utility text-lg { color: red; }\n@text { lg: 1.125rem, 1.5; }",
		cls: "text-lg/7",
		emits: ["font-size", "line-height"],
		claims: ["color"],
		reason:
			"a modifier on a custom utility is an alpha, and it applies only where the body carries a colour slot — `@utility text-lg { color: red }` has none, so the engine refuses the modifier and the class falls through to the built-in size. The claim is the custom utility's, because the snapshot carries the properties a body declares and not the values that decide whether an alpha lands. Closing it needs a per-utility 'takes an alpha' bit in the snapshot, which is a format change; the strip itself is what makes `inset-shadow-sm/50` conflict with its own size, so it stays",
	},
	"a value the built-ins decline under a nested-only functional root": {
		css: "@utility flex-* { &:hover { gap: var(--value); } }",
		cls: "flex-zzz",
		emits: [],
		claims: ["flex"],
		reason:
			"the defer gate is per-root, not per-value: the root declares nothing at the root, so the class keeps the built-in family's claim — right for `flex-2`, which still emits `flex: 2` under the hover block, and an over-claim for `flex-zzz`, which the built-ins decline. `createThemeSnapshot` takes a theme, not a class list, so a per-value answer is not available to it; it is the same approximation `text-red-500` already gets in a theme with no `red`",
	},
};

describe("known engine ↔ ri() divergences", () => {
	rows(KNOWN_DIVERGENCES, (_name, { css, cls, emits, claims }) => {
		expect(readClass(cls, replacing(css))).toEqual({ emits, claims });
		// The row exists because the two differ. When they stop differing the
		// divergence is closed and the row has to go.
		expect(claims).not.toEqual(emits);
	});
});

describe("which project utility answers a class, read the same on both sides", () => {
	// Each once answered differently: `ri()` kept a copy of the engine's matcher,
	// which stripped a `/modifier` before it asked the roots, and let a root take
	// an empty value.
	rows<readonly [css: string, cls: string, emits: readonly string[]]>(
		{
			"a modifier-shaped value under a root, beside a static of its base": [
				"@utility ratio-* { aspect-ratio: var(--value); }\n@utility ratio-16 { width: 16px; }",
				"ratio-16/9",
				["aspect-ratio"],
			],
			"a root's name and its hyphen, with no value": [
				"@utility glow-* { box-shadow: 0 0 var(--value) red; }",
				"glow-",
				[],
			],
		},
		(_name, [css, cls, emits]) => {
			expect(readClass(cls, replacing(css))).toEqual({ emits, claims: emits });
		},
	);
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
	const claims = claimsFor(theme);
	for (const cls of ["bottom-4", "bottom-zzz"]) {
		expect(readClass(cls, theme, claims), cls).toEqual({ emits: ["--probe"], claims: ["--probe"] });
	}
	// A keyword of the built-in family is a whole name the functional root
	// cannot take, so the built-in answers it on both sides.
	for (const cls of ["bottom-auto", "bottom-full"]) {
		expect(readClass(cls, theme, claims), cls).toEqual({
			emits: ["inset-block-end"],
			claims: ["inset-block-end"],
		});
	}
	// One real property beside them and the real property decides alone, which
	// is the case the filter exists for.
	const withReal = claimsFor(
		replacing("@utility bottom-* { --probe: var(--value); inset-block-end: var(--value); }"),
	);
	expect(withReal("bottom-4")).toEqual(["inset-block-end"]);
	expect(withReal("bottom-auto")).toEqual(["inset-block-end"]);
});

describe("a shadow's `/modifier` adds only an alpha slot nothing claims", () => {
	// The shadow utilities the Tailwind preset writes, read from the preset
	// itself: a copy of them drifted from every body it claimed to be.
	const PRESET = presetTheme();

	// The modifier changes values and adds the family's own alpha slot, ahead of
	// what the plain form emits. No class claims that slot, so no merge can drop
	// it from under a colour class that reads it, and the two spellings stay
	// indistinguishable to `ri()`. A claim that drifted either way would keep two
	// classes the CSS has fighting over one property, or drop one that styles
	// something the other does not.
	rows(
		{
			"shadow-md/20": ["shadow-md", "--ri-shadow-alpha"],
			"inset-shadow-sm/50": ["inset-shadow-sm", "--ri-inset-shadow-alpha"],
			"text-shadow-lg/50": ["text-shadow-lg", "--ri-text-shadow-alpha"],
			"drop-shadow-md/25": ["drop-shadow-md", "--ri-drop-shadow-alpha"],
			"shadow-[0_1px_2px_red]/50": ["shadow-[0_1px_2px_red]", "--ri-shadow-alpha"],
			"text-shadow-[0_1px_red]/50": ["text-shadow-[0_1px_red]", "--ri-text-shadow-alpha"],
		},
		(tinted, [plain, alphaSlot]) => {
			const claims = claimsFor(PRESET);
			const bare = readClass(plain, PRESET, claims);
			expect(readClass(tinted, PRESET, claims)).toEqual({
				emits: [alphaSlot, ...bare.emits],
				claims: bare.claims,
			});
		},
	);
});

/**
 * A value form with no negative (`-inset-auto`, `-order-first`), under each
 * utility a project can write over its name: the CSS that declares it, for the
 * name, and what then answers the `-` spelling.
 *
 * - **The built-in refuses the sign**, before any custom lookup, so the class
 *   compiles to nothing and claims nothing. A nested-only static leaves the
 *   built-in rule standing under it — `inset: auto` under `inset-auto`, and
 *   nothing at all under `-inset-auto`, because `auto` has no sign. Registered
 *   as the properties resolving the utility's own name gives, the claim followed
 *   the sign into the class that emits nothing, and `ri("inset-4 -inset-auto")`
 *   returned `-inset-auto` alone. That was the shape that was real.
 * - **The static's body**, where the static declares at its root and so
 *   replaces the built-in: the class emits the body, and claims what it emits.
 */
const OVER_A_NAME_WITH_NO_NEGATIVE: Readonly<
	Record<string, readonly [over: (name: string) => string, signed: "refused" | "the static's body"]>
> = {
	"no project utility": [() => "", "refused"],
	"a functional root over the name's family": [
		() =>
			[...new Set([...NAMES_WITH_NO_NEGATIVE].map((name) => name.slice(0, name.lastIndexOf("-"))))]
				.map((root) => `@utility ${root}-* { gap: var(--value); }`)
				.join("\n"),
		"refused",
	],
	"a static of the name, nested-only": [
		(name) => `@utility ${name} { &:hover { color: red; } }`,
		"refused",
	],
	"a static of the name, declaring at the root": [
		(name) => `@utility ${name} { outline: 0; }`,
		"the static's body",
	],
	"a static of the name, of custom properties only": [
		(name) => `@utility ${name} { --probe: 1; }`,
		"the static's body",
	],
};

/** The distinct members of `list`, sorted: a claim compared with an emission as a set. */
const members = (list: readonly string[]): string[] => [...new Set(list)].sort();

describe("the `-` spelling of a value form with no negative, and the name itself, under", () => {
	rows(OVER_A_NAME_WITH_NO_NEGATIVE, (_project, [over, signed]) => {
		// One theme, and one claim reader, per stylesheet: a row may share one across its names.
		const read = new Map<string, readonly [ResolvedTheme, (cls: string) => readonly string[]]>();
		const wrong = [...NAMES_WITH_NO_NEGATIVE].flatMap((name) => {
			const css = over(name);
			let project = read.get(css);
			if (project === undefined) {
				const theme = replacing(css);
				project = [theme, claimsFor(theme)];
				read.set(css, project);
			}
			const [theme, claims] = project;
			const faults = [phantomClaim(name, readClass(name, theme, claims))];
			const negative = readClass(`-${name}`, theme, claims);
			// What the `-` spelling may emit, and so must claim: nothing where the sign is refused.
			const answer = signed === "refused" ? "" : members(negative.emits).join();
			if (members(negative.emits).join() !== answer || members(negative.claims).join() !== answer) {
				faults.push(
					`-${name} emits [${negative.emits.join(", ")}], claims [${negative.claims.join(", ")}]`,
				);
			}
			return faults.flatMap((fault) => fault ?? []);
		});
		expect(wrong).toEqual([]);
	});
});
