/**
 * utilities/enumerate.ts — the finite completion universe a theme offers: every
 * class the resolver answers that an editor, the generated `ri()` types and the
 * merge parity walk (__tests__/merge/merge-parity-props.test.ts) can see.
 */

import { describe, expect, test } from "vitest";
import { createClassInspector } from "../../src/engine/inspector.js";
import { BUILTIN_STATIC_PROPS } from "../../src/merge/claim-tables.js";
import { compareCodeUnits } from "../../src/text.js";
import { enumerateClassNames, UTILITY_VALUE_SPACES } from "../../src/utilities/enumerate.js";
import { BETWEEN_REVERSE } from "../../src/utilities/between.js";
import { wholeNamesOf } from "../../src/utilities/roots/index.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { readFile } from "../helpers/candidates.js";
import { everyLadder, rowOf } from "../helpers/roots.js";
import { presetTheme } from "../helpers/preset.js";
import { resolveClass } from "../helpers/resolve.js";
import { rows } from "../helpers/rows.js";
import { defaultTheme, readTheme, themeOf } from "../helpers/theme.js";

// Enumerating probes the resolver once per candidate, so each theme's universe
// is computed once for the file.
const shipped = enumerateClassNames(defaultTheme());
const shippedNames = new Set(shipped.classes.map((c) => c.name));
const shippedByName = new Map(shipped.classes.map((c) => [c.name, c]));

/** Each filter function's root on the `filter` chain and on the backdrop one. */
const onBothChains = (fns: readonly string[]): string[] =>
	fns.flatMap((fn) => [fn, `backdrop-${fn}`]);

/** Whether the resolver answers `name` against the shipped defaults. */
const resolves = (name: string): boolean => resolveClass(name).result !== null;

const customTheme = themeOf(`
${BRAND_COLOR}@utility card { background: red; padding: 1rem; }
@utility glow-* { box-shadow: 0 0 8px; }
`);
const custom = enumerateClassNames(customTheme);

describe("value-space table coverage", () => {
	test("every static utility from the merge tables is enumerated", () => {
		// The generated `ri()` claim table plus the parser's own list. The
		// enumeration is not seeded from them, so every claimed static has to be
		// reachable from a generator's own static map or from its root's value
		// space, and a claim row for a class no table names fails here instead of
		// quietly enlarging the universe the merge parity walk reads.
		const missing = [...Object.keys(BUILTIN_STATIC_PROPS), ...wholeNamesOf("wholeByRoot")].filter(
			(name) => !shippedNames.has(name),
		);
		expect(missing, `statics missing from enumeration: ${missing.join(", ")}`).toEqual([]);
	});
});

describe("enumeration validity", () => {
	// The core guarantee: everything enumerated is accepted by the inspector
	// (and therefore by the compiler — see the inspector's parity suite).
	test.each([
		["default", defaultTheme(), shipped],
		["custom", customTheme, custom],
	] as const)("every enumerated class validates (%s theme)", (_label, theme, { classes }) => {
		const inspector = createClassInspector(theme);
		const invalid = classes.filter((c) => !inspector.validate(c.name).ok);
		expect(
			invalid.map((c) => c.name),
			"enumerated classes must all validate",
		).toEqual([]);
		expect(classes.length).toBeGreaterThan(300);
	});

	test("names are unique and sorted", () => {
		const names = shipped.classes.map((c) => c.name);
		expect(new Set(names).size).toBe(names.length);
		expect(names).toEqual([...names].sort(compareCodeUnits));
	});
});

describe("enumeration richness", () => {
	// Named scales are enumerated from the theme, and none ships, so this theme
	// defines the tokens the checks below name.
	const { classes, templates } = enumerateClassNames(
		themeOf("@text { lg: 1.25rem, 1.4; }\n@weight { bold: 700; }"),
	);
	const names = new Set(classes.map((c) => c.name));

	test.each([
		"flex",
		"justify-center",
		"items-center",
		"overflow-hidden",
		"sr-only",
		"bg-cover",
		"bg-theme-500",
		"text-theme-500",
		"border-transparent",
		"text-lg",
		"font-sans",
		"font-bold",
		"p-4",
		"gap-2",
		"z-10",
		"opacity-50",
		"cursor-pointer",
		"grid-cols-3",
		"col-span-2",
		"stroke-cap-round",
		"rounded-bs-2",
		"rounded-be-4",
	])("enumerates %s", (name) => {
		expect(names.has(name), `expected "${name}" in enumeration`).toBe(true);
	});

	test("functional classes carry root and kind", () => {
		expect(classes.find((c) => c.name === "bg-theme-500")).toMatchObject({
			root: "bg",
			kind: "color",
		});
		expect(classes.find((c) => c.name === "p-4")).toMatchObject({ root: "p", kind: "spacing" });
	});

	test("a special colour is a colour, as a theme colour is", () => {
		for (const name of ["bg-transparent", "text-current", "border-inherit", "fill-ink"]) {
			expect(
				classes.find((c) => c.name === name),
				name,
			).toMatchObject({ kind: "color" });
		}
		for (const root of ["bg", "text", "fill", "from", "accent"]) {
			expect(UTILITY_VALUE_SPACES.get(root)?.kinds, root).toContain("color");
			expect(UTILITY_VALUE_SPACES.get(root)?.kinds, root).not.toContain("special-color");
		}
	});

	test("spacing roots emit templates", () => {
		expect(templates.find((t) => t.root === "p")).toMatchObject({
			kind: "spacing",
			example: "p-4",
		});
		expect(templates.find((t) => t.root === "gap")).toMatchObject({ kind: "spacing" });
	});

	test("font weights enumerate as the nine steps plus an open number template", () => {
		for (const step of ["100", "400", "900"]) {
			expect(names.has(`font-${step}`), `font-${step}`).toBe(true);
		}
		expect(templates.find((t) => t.root === "font")).toMatchObject({ kind: "number" });
	});

	test("custom utilities enumerate as classes or templates", () => {
		expect(custom.classes.some((c) => c.name === "card" && c.kind === "custom")).toBe(true);
		expect(custom.templates.some((t) => t.root === "glow" && t.kind === "custom")).toBe(true);
		expect(custom.classes.some((c) => c.name === "bg-brand-500")).toBe(true);
	});

	test("a custom utility that shadows a built-in enumerates as custom", () => {
		// `flex` is the project's class (the resolver asks custom utilities first,
		// and RI-1032 reports the shadow), so an editor must not label it as the
		// built-in it took the name from.
		const { theme, codes } = readTheme("@utility flex { gap: 1rem; }");
		expect(codes).toEqual(["RI-1032"]);
		const { classes: shadowed } = enumerateClassNames(theme);
		expect(shadowed.find((c) => c.name === "flex")).toMatchObject({ kind: "custom" });
		// The statics of the family are still the built-ins'.
		expect(shadowed.find((c) => c.name === "flex-row")).toMatchObject({ kind: "static" });
	});
});

/**
 * The families whose whole names a DYNAMIC resolver answers — no static map holds
 * them, so the only way into the enumeration is their root's value space.
 *
 * Why it matters beyond completions: `__tests__/merge/merge-parity-props.test.ts`
 * walks this enumeration to hold every emission to its `ri()` claim. Were the
 * enumeration seeded from the generated claim table, a class whose only mention
 * is a claim row would be in the walk because it has a claim — deleting the row
 * would shrink the universe rather than fail the walk, and a class that emits
 * while claiming nothing could not be seen. Each list below is read off the
 * table its resolver reads, so a value that family gains or loses moves both
 * sides at once.
 */
const DYNAMIC_FAMILY_VALUES: ReadonlyArray<readonly [family: string, names: readonly string[]]> = [
	// spacing.ts / borders.ts: the flag both between-children families answer.
	[
		"between-children reverse flags",
		["space-x", "space-y"].map((root) => `${root}-${BETWEEN_REVERSE}`),
	],
	// borders.ts: each divider axis bare, reversed and at a width — the widths only
	// reach here because the axes are roots of their own, which is what a width's
	// open space needs.
	[
		"divide axes and widths",
		[
			...["divide-x", "divide-y"].flatMap((root) => [
				root,
				`${root}-${BETWEEN_REVERSE}`,
				`${root}-4`,
			]),
		],
	],
	// effects/shadows.ts: the shared family template's two resets, as the box
	// shadow's row states them, on every family that composes it.
	// `drop-shadow-initial` is the one it declines.
	[
		"shadow resets",
		["shadow", "inset-shadow", "text-shadow", "drop-shadow"].flatMap((root) =>
			rowOf("shadow").whole.map((value) => `${root}-${value}`),
		),
	],
	// effects/shadows.ts: a bare ring is the family's own value, a 1px ring.
	["bare rings", ["ring", "inset-ring"]],
	// effects/filters.ts: every chain member, on both chains, in each shape its
	// value takes — the bare name that is a value of its own, an amount past 100%,
	// an angle, and the backdrop-only member, `backdrop-opacity`. Each member is a
	// root of its own, so its value space reaches completions, the generated types
	// and the parity walk.
	[
		"filter chain members",
		[
			...onBothChains(["grayscale", "invert", "sepia"]).flatMap((root) => [root, `${root}-50`]),
			...onBothChains(["brightness", "contrast", "saturate"]).map((root) => `${root}-150`),
			...onBothChains(["hue-rotate"]).map((root) => `${root}-90`),
			"backdrop-opacity-50",
		],
	],
	// effects/filters.ts: the blur slot's reset on both chains, and the backdrop
	// chain's whole-chain reset (its filter-side twin is a static).
	[
		"filter chain resets",
		[
			...rowOf("blur").whole.flatMap((value) => [`blur-${value}`, `backdrop-blur-${value}`]),
			"backdrop-filter-none",
		],
	],
	// animations.ts: the two sign-sensitive rotations, the spin ladders' bare roots.
	[
		"bare spin rotations",
		everyLadder()
			.map(([root]) => root)
			.filter((root) => root.startsWith("spin-")),
	],
];

describe("the dynamically answered families come from their own value tables", () => {
	test.each(DYNAMIC_FAMILY_VALUES)(
		"%s: the enumeration holds exactly the ones that resolve",
		(_family, names) => {
			expect(names.length).toBeGreaterThan(0);
			for (const name of names) {
				expect(shippedByName.has(name), name).toBe(resolves(name));
			}
		},
	);

	test.each(DYNAMIC_FAMILY_VALUES)("%s: none of them arrives as a static", (_family, names) => {
		// `static` labels a class that came from a generator's static-map keys, and
		// no static map holds these. The label is the provenance: `static` here would
		// mean a hand-kept name list is carrying the class, which would make the
		// walk's universe depend on the claim table.
		for (const name of names) {
			const entry = shippedByName.get(name);
			if (entry === undefined) continue; // declined by its family — asserted above
			expect(entry.kind, name).not.toBe("static");
			expect(entry.root, name).not.toBeNull();
		}
	});

	test("a class the claim table has no row for is in the universe all the same", () => {
		// The measure, in one class: `ring-inset` is answered by the ring resolver,
		// has no row in the generated claim table — its root claims it — and is
		// enumerated from the ring row's keywords, which is how a family's whole
		// names reach the enumeration with no claim row naming them.
		expect(Object.hasOwn(BUILTIN_STATIC_PROPS, "ring-inset")).toBe(false);
		expect(resolves("ring-inset")).toBe(true);
		expect(shippedByName.has("ring-inset")).toBe(true);
	});
});

/** What the shipped defaults answer for a class an editor might be offered. */
type Offer =
	/** It resolves, and the enumeration offers it. */
	| "offered"
	/** It is no class: nothing resolves it, and nothing offers it. */
	| "no class"
	/** It resolves and is not offered, by decision — and why. */
	| { readonly notOffered: string };

const each = (names: readonly string[], offer: Offer) =>
	names.map((name) => [name, offer] as const);
const amounts = (roots: readonly string[], values: readonly string[], offer: Offer) =>
	each(
		roots.flatMap((root) => values.map((value) => `${root}-${value}`)),
		offer,
	);

/**
 * A class that resolves but is not enumerated is invisible to the editor API,
 * the strict `ri()` types and the suggestion corpus; one that is enumerated but
 * does not resolve is a completion the compiler discards. These families' value
 * spaces are drawn wider than one name list, so each class here is held to
 * both: what it resolves to, and whether it is offered. The few that resolve
 * and are not offered say why.
 */
const OFFERS: ReadonlyArray<readonly [name: string, offer: Offer]> = [
	// The container ladder resolves on `w-`, `min-w-`, `max-w-`, `basis-`,
	// `columns-` and the inline-axis logical forms, so an editor has to offer it.
	// Those rows read the container sizes, not the theme's breakpoint names — a
	// set no sizing table has a key for, so `max-w-md` would resolve and never be
	// suggested. The block axis has no container size.
	...each(
		["w-md", "w-3xs", "min-w-md", "max-w-md", "max-w-7xl", "basis-md", "columns-3xs", "inline-md"],
		"offered",
	),
	...each(["h-md", "size-md", "block-md", "min-h-md"], "no class"),
	// `auto` is a minimum size and no maximum one; the union of named values is
	// offered to every sizing root and filtered by what each resolves, so the
	// logical spellings follow the physical ones and nothing invalid leaks in.
	...each(["min-w-auto", "min-h-auto"], "offered"),
	...each(["max-w-auto", "max-h-auto", "max-block-auto", "max-inline-auto"], "no class"),
	...each(
		[
			"min-inline-full",
			"max-inline-full",
			"min-block-0",
			"min-block-auto",
			"min-block-full",
			"max-block-full",
			"max-block-none",
			"inline-full",
			"block-full",
			"block-screen",
		],
		"offered",
	),
	// Every translate fraction, on both axes and the shorthand.
	...amounts(
		["translate-x", "translate-y", "translate"],
		["1/2", "1/3", "2/3", "5/12", "11/12"],
		"offered",
	),
	// The bare chain enablers and keywords.
	...each(["translate-3d", "transform", "filter", "backdrop-filter", "basis-px"], "offered"),
	// The ring-offset family and `ring-inset` resolve through the `ring` dispatch,
	// so the resolver answers them whether or not the enumerator offers them — an
	// editor would then complete `ring-2` but never `ring-offset-2`. A row's value
	// space is declared apart from what its resolver accepts, which is the drift
	// this table catches. The family takes colours too, as `ring` does.
	...each(
		["ring-inset", "ring-offset-0", "ring-offset-2", "ring-offset-4", "ring-offset-transparent"],
		"offered",
	),
	// `inset-ring` is already inset: `inset-ring-inset` is a class in neither
	// engine, so the keyword belongs to the outer root alone.
	["inset-ring-inset", "no class"],
	// The shadow resets, on exactly the families that have them. Neither of the
	// two left is a Tailwind class, and neither resolves here.
	...each(
		[
			"shadow-none",
			"shadow-initial",
			"inset-shadow-none",
			"inset-shadow-initial",
			"text-shadow-none",
			"text-shadow-initial",
			"drop-shadow-none",
		],
		"offered",
	),
	...each(["drop-shadow-initial", "ring-initial"], "no class"),
	// Each filter-chain member is a root of its own — the root
	// `merge/prefix-props.generated.ts` claims by — so each states its own value space.
	// `brightness`, `contrast` and `saturate` sample amounts above 100, which
	// nothing clamps there, and have no bare class.
	...amounts(
		["brightness", "contrast", "saturate"].flatMap((root) => [root, `backdrop-${root}`]),
		["0", "50", "100", "125", "150", "200"],
		"offered",
	),
	...each(["brightness", "contrast", "saturate"], "no class"),
	// `grayscale`, `invert` and `sepia` keep the plain percentage ladder, and
	// their bare form is a value of its own.
	...amounts(
		["grayscale", "invert", "sepia"].flatMap((root) => [root, `backdrop-${root}`]),
		["100"],
		"offered",
	),
	...each(
		["grayscale", "invert", "sepia"].flatMap((root) => [root, `backdrop-${root}`]),
		"offered",
	),
	...amounts(
		["grayscale", "invert", "sepia", "backdrop-grayscale", "backdrop-invert", "backdrop-sepia"],
		["200"],
		{
			notOffered:
				"CSS clamps the amount at 100%, so the offer would be a completion for `grayscale(100%)` spelled misleadingly",
		},
	),
	// `hue-rotate`, the chain's one angle, on both chains. The angle is no
	// percentage: `hue` alone is no class, and the root that answers the family
	// is `hue-rotate`, the one `ri()` claims by and the parser splits.
	...amounts(
		["hue-rotate", "backdrop-hue-rotate"],
		["0", "15", "30", "60", "90", "180"],
		"offered",
	),
	...each(["hue", "hue-rotate"], "no class"),
	// `backdrop-opacity`, the member only the backdrop chain has, clamps at 100%
	// as `opacity()` does, and has no bare form.
	...amounts(["backdrop-opacity"], ["0", "50", "100"], "offered"),
	[
		"backdrop-opacity-200",
		{
			notOffered:
				"CSS clamps `opacity()` at 100%, so the offer would spell `opacity(100%)` misleadingly",
		},
	],
	["backdrop-opacity", "no class"],
	// Each divider axis is a root of its own and takes a width; `divide-3` is no
	// divider, since a width belongs to an axis.
	...amounts(["divide-x", "divide-y"], ["0", "2", "4", "8"], "offered"),
	["divide-3", "no class"],
];

describe("a class is offered exactly when it resolves, or says why not", () => {
	rows(OFFERS, (name, offer) => {
		expect({ resolves: resolves(name), offered: shippedNames.has(name) }).toEqual({
			resolves: offer !== "no class",
			offered: offer === "offered",
		});
	});
});

describe("the divider axes state their own value spaces", () => {
	test("the space is every integer, which a template states", () => {
		// The samples are not the claim — the template is, which is what
		// `divide-x-${number}` in the generated types and the completion snippet read.
		const templates = new Map(shipped.templates.map((t) => [t.root, t.kind]));
		for (const root of ["divide-x", "divide-y"]) expect(templates.get(root), root).toBe("number");
	});
});

/**
 * A theme's `DEFAULT` token is what the bare class reads, so it names `rounded`,
 * not `rounded-DEFAULT`. The resolver looks the key up either way, so the probe
 * alone would let the suffixed spelling through — a completion no scanner
 * extracts, for every radius side, `shadow` and `blur` under the Tailwind preset.
 */
describe("a DEFAULT token", () => {
	const theme = presetTheme();
	const names = enumerateClassNames(theme).classes.map((c) => c.name);

	test("is offered as the bare class", () => {
		expect(names.filter((name) => name.includes("DEFAULT"))).toEqual([]);
		for (const name of ["rounded", "rounded-t", "rounded-tl", "shadow", "blur"]) {
			expect(names, name).toContain(name);
		}
	});

	test("every enumerated name is a class the scanner extracts", () => {
		const content = names.map((name) => `<div class="${name}"></div>`).join("\n");
		const extracted = readFile({ path: "all.html", content }).classes;
		expect(names.filter((name) => !extracted.has(name))).toEqual([]);
	});

	/**
	 * Each `backdrop-*` filter is the root of the filter it mirrors, one segment
	 * down, so it offers what that root offers: every `backdrop-blur-<theme
	 * name>`, the bare `backdrop-blur`, and every `backdrop-grayscale-<n>`.
	 */
	test("the backdrop family offers what the roots it mirrors offer", () => {
		const offered = new Set(names);
		// `blur-in`/`blur-out` and their amounts are the enter/exit animation, not a
		// filter, and `backdrop-filter` has no counterpart for them.
		for (const blur of names.filter(
			(name) => /^blur(-|$)/.test(name) && !/^blur-(in|out)(-|$)/.test(name),
		)) {
			expect(offered, blur).toContain(`backdrop-${blur}`);
		}
		// The percentage half is what `grayscale`/`invert`/`sepia` offer.
		for (const fn of ["grayscale", "invert", "sepia"]) {
			for (const percent of names.filter((name) => name.startsWith(`${fn}-`))) {
				expect(offered, percent).toContain(`backdrop-${percent}`);
			}
			expect(offered, fn).toContain(`backdrop-${fn}`);
		}
	});
});

describe("what the enumeration offers of a theme's colours", () => {
	test("offers a colour the bare name resolves to, on every colour root, and no ramp's bare name", () => {
		const theme = themeOf("@color { brand: #123456; alias: brand; sea: 0.1 180; }");
		const names = new Set(enumerateClassNames(theme).classes.map((entry) => entry.name));
		for (const cls of ["bg-brand", "text-brand", "border-brand", "bg-alias", "bg-sea-500"]) {
			expect(names, cls).toContain(cls);
		}
		expect(names).not.toContain("bg-sea");
		expect(names).not.toContain("bg-brand-500");
	});

	test("offers `via-none`, the fixed name that clears the middle stop", () => {
		expect(shippedNames.has("via-none")).toBe(true);
	});
});
