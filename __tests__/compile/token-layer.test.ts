/**
 * The token layer's demand (compile/token-layer.ts, written by
 * compile/assembly.ts): the `:root` section ahead of the rules holds the
 * variable of each token the stylesheet reads — through a class, the project's
 * own CSS, `--theme()`, a custom utility, or another token's value — sorted by
 * codepoint so the bytes are the same on every machine, and none it does not.
 *
 * This suite owns that rule, and asks it the way a project spells the demand:
 * one stylesheet and the classes it is compiled for, through the whole compile
 * (`compileStylesheet`). `renderStylesheet` is held byte for byte to the same
 * compile by render.test.ts, so a second entry point adds no case here. The
 * order table alone fills a usage set by hand, because it is keyed by the
 * family registry rather than by a spelling.
 */

import { describe, expect, it } from "vitest";
import { assembleStylesheet } from "../../src/compile/assembly.js";
import { createCompiler } from "../../src/engine/index.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { FLAT_SCALES } from "../../src/theme/scales.js";
import type { TokenFamilyUsage } from "../../src/theme/token-refs.js";
import { DISCARD } from "../../src/report.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { type CompiledStylesheet, compileStylesheet } from "../helpers/stylesheet.js";
import { defaultTheme } from "../helpers/theme.js";

/**
 * The bare `:root` section of a compile — the token layer, which comes ahead of
 * the corner-shape block's own `:root`. Not the `:where(:root)` block a
 * referencing stylesheet writes, which is `tokenLayer` (helpers/compiled-css.ts).
 */
const rootSection = ({ sections }: Pick<CompiledStylesheet, "sections">): string =>
	sections.find((section) => section.startsWith(":root {")) ?? "";

describe("token order", () => {
	/** The token layer the assembler writes against `theme` for a compile that read `names` from `set`. */
	function layerFor(
		theme: ResolvedTheme,
		set: keyof TokenFamilyUsage,
		names: readonly string[],
	): string {
		const usage = createCompiler().compile([], theme);
		for (const name of names) usage[set].add(name);
		return rootSection({ sections: assembleStylesheet(usage, theme, DISCARD) });
	}

	/**
	 * A theme record for every family with one variable per token, the usage set
	 * that records what a stylesheet reads of it, and its prefix: each flat
	 * scale's from its FLAT_SCALES row, then the three that are not flat scales.
	 */
	const FAMILIES: Array<
		[prefix: string, theme: Partial<ResolvedTheme>, used: keyof TokenFamilyUsage]
	> = [
		...Object.entries(FLAT_SCALES).map(
			([prefix, { field, usage }]): [string, Partial<ResolvedTheme>, keyof TokenFamilyUsage] => [
				prefix,
				{ [field]: { a: "1", B: "2" } },
				usage,
			],
		),
		[
			"text",
			{
				text: {
					a: { fontSize: "1rem", lineHeight: "1" },
					B: { fontSize: "2rem", lineHeight: "1" },
				},
			},
			"usedTextSizes",
		],
		[
			"animate",
			{
				animations: {
					a: { shorthand: "a 1s linear infinite", keyframes: "" },
					B: { shorthand: "B 1s linear infinite", keyframes: "" },
				},
			},
			"usedAnimations",
		],
		["weight", { weights: { a: 400, B: 700 } }, "usedWeights"],
	];

	// "B" < "a" by codepoint while ICU collation orders "a" first: a pair that
	// tells the two apart, so the test fails if the sort becomes localeCompare.
	it.each(FAMILIES)("writes the --%s tokens by codepoint", (prefix, record, used) => {
		const css = layerFor({ ...defaultTheme(), ...record }, used, ["a", "B"]);
		const b = css.indexOf(`--${prefix}-B:`);
		const a = css.indexOf(`--${prefix}-a:`);
		expect(b, css).toBeGreaterThan(-1);
		expect(a, css).toBeGreaterThan(b);
	});

	it("writes the system font stacks by codepoint", () => {
		const css = layerFor({ ...defaultTheme(), fonts: [] }, "usedFonts", ["serif", "mono", "sans"]);
		const mono = css.indexOf("--font-mono:");
		const sans = css.indexOf("--font-sans:");
		const serif = css.indexOf("--font-serif:");
		expect(mono).toBeGreaterThan(-1);
		expect(mono).toBeLessThan(sans);
		expect(sans).toBeLessThan(serif);
	});
});

// No type scale ships, so every text-token row defines its own @text size.
const TEXT = "@text { lg: 1.25rem, 1.4; }";

/**
 * A duration and a curve are values a stylesheet reads, as a shadow or a text
 * size is. `duration-<name>` times a transition and nothing else, so a rule
 * that fades one property and moves another on its own timing has only the
 * variables to read.
 */
const MOTION =
	"@duration { fast: 120ms; normal: 150ms; slow: 200ms; }\n@ease { standard: ease-out; spring: cubic-bezier(0.16, 1, 0.3, 1); }";

/**
 * Every other scale holds one value per name, and a stylesheet reads it the
 * same way: a weight or a tracking a class cannot give on its own, a z-index
 * two rules have to agree on, a breakpoint a container is capped at.
 */
const SCALES = [
	"@breakpoint { sm: 40rem; md: 48rem; }",
	"@weight { normal: 400; bold: 700; }",
	"@tracking { tight: -0.025em; wide: 0.025em; }",
	"@leading { snug: 1.375; loose: 2; }",
	"@blur { soft: 4px; hard: 12px; }",
	"@z { modal: 100; toast: 200; }",
	"@opacity { dim: 0.5; faint: 0.2; }",
].join("\n");

const SHADOWS =
	"@shadow { DEFAULT: 0 1px 3px oklch(0 0 0 / 0.1); md: 0 4px 6px oklch(0 0 0 / 0.1); }";
const COLOR_ALIAS = "@color { brand: 0.18 330; accent: brand; }";
const EXPLICIT_ALIAS = "@color { surface: oklch(0.98 0.01 260); accent: surface; }";
const INLINE_PALETTE = "@color { ocean { ramp: 0.16 222; data-theme: true; } }";
const STOP_COLOR = "@color { background: theme-22; }";

/**
 * What a stylesheet compiled for its classes writes, and what it leaves out:
 * the rule as one row each. `writes` is what the `:root` section holds — a
 * token as its declaration (`--name:`), so a rule that merely reads it
 * (`var(--name)`) does not count as writing it, and nor does a declaration in
 * a utility rule or a `[data-theme]` block. `elsewhere` is what the rest of
 * the stylesheet writes, for a row whose point is that rule or block. `omits`
 * holds against the whole stylesheet: a token left out is in no section.
 */
const DEMAND: ReadonlyArray<
	[
		why: string,
		css: string,
		classes: readonly string[],
		writes: string[],
		omits: string[],
		elsewhere?: string[],
	]
> = [
	// What reads a token.
	[
		"a text size the project's CSS reads",
		`${TEXT}\nbody { font-size: var(--text-lg); }`,
		[],
		["--text-lg:"],
		[],
	],
	["a text size a class reads", TEXT, ["text-lg"], ["--text-lg:"], []],
	[
		"the font slot the preflight core reads",
		'@font { sans: "Onest" from google; }',
		[],
		["--font-sans:"],
		[],
	],
	[
		"a font slot, a text size and its leading the project's CSS reads",
		`${TEXT}\n@font { sans: "Onest" from google; mono: "Anonymous Pro" from google; }\nbody { font-family: var(--font-sans); font-size: var(--text-lg); line-height: var(--text-lg-leading); }`,
		[],
		["--font-sans:", "--text-lg:", "--text-lg-leading:"],
		[],
	],
	[
		"a text size, font, shadow or animation a fallback reference reads",
		// These four used to count only `var(--name)`, so the fallback spelling
		// pruned the token and the fallback painted instead, with no warning.
		`${TEXT}\n@font { display: "Satoshi"; }\n@shadow { card: 0 4px 8px black; }\n@animate { spin { animation: spin 1s linear infinite; @keyframes spin { to { rotate: 360deg; } } } }\n.x { font-size: var(--text-lg, 1rem); font-family: var(--font-display, serif); box-shadow: var(--shadow-card, none); animation: var(--animate-spin, none); }`,
		[],
		[
			"--text-lg: 1.25rem;",
			"--font-display:",
			"--shadow-card: 0 4px 8px black;",
			"--animate-spin: spin 1s linear infinite;",
		],
		[],
	],
	[
		"the @duration and @ease tokens the project's CSS reads, fallback form included",
		`${MOTION}\n.bar { transition: translate var(--duration-slow) var(--ease-spring), opacity var(--duration-fast, 1s) var(--ease-standard); }`,
		[],
		[
			"--duration-fast: 120ms;",
			"--duration-slow: 200ms;",
			"--ease-spring: cubic-bezier(0.16, 1, 0.3, 1);",
			"--ease-standard: ease-out;",
		],
		["--duration-normal:"],
	],
	[
		"the @duration and @ease tokens a custom utility reads, while it is used",
		`${MOTION}\n@utility fade { transition: opacity var(--duration-fast) var(--ease-standard); }`,
		["fade"],
		["--duration-fast: 120ms;", "--ease-standard: ease-out;"],
		[],
	],
	[
		"no @duration or @ease token for a custom utility nothing uses",
		`${MOTION}\n@utility fade { transition: opacity var(--duration-fast) var(--ease-standard); }`,
		["flex"],
		[],
		["--duration-fast", "--ease-standard"],
	],
	[
		"no @duration or @ease token for the classes, which write the value",
		MOTION,
		["duration-fast", "ease-standard"],
		[],
		["--duration-fast", "--ease-standard"],
		["transition-duration: 120ms;", "transition-timing-function: ease-out;"],
	],
	[
		"the token of every scale the project's CSS reads, fallback form included",
		`${SCALES}\n.panel { max-width: var(--breakpoint-md); font-weight: var(--weight-bold); letter-spacing: var(--tracking-tight, 0); line-height: var(--leading-snug); filter: blur(var(--blur-soft)); z-index: var(--z-modal); opacity: var(--opacity-dim); }`,
		[],
		[
			"--breakpoint-md: 48rem;",
			"--weight-bold: 700;",
			"--tracking-tight: -0.025em;",
			"--leading-snug: 1.375;",
			"--blur-soft: 4px;",
			"--z-modal: 100;",
			"--opacity-dim: 0.5;",
		],
		[
			"--breakpoint-sm",
			"--weight-normal",
			"--tracking-wide",
			"--leading-loose",
			"--blur-hard",
			"--z-toast",
			"--opacity-faint",
		],
	],
	[
		"no scale token for the classes, which write the value",
		SCALES,
		[
			"md:block",
			"font-bold",
			"tracking-tight",
			"leading-snug",
			"blur-soft",
			"z-modal",
			"opacity-dim",
		],
		[],
		["--breakpoint-", "--weight-", "--tracking-", "--leading-", "--blur-", "--z-", "--opacity-"],
		["font-weight: 700;", "letter-spacing: -0.025em;"],
	],

	// A @shadow token. A shadow utility inlines the value with a colour slot,
	// because a slot written into a `:root` token resolves against `:root` and
	// can never see the element's `shadow-{color}`; so the token is no longer
	// referenced and prunes away, as Tailwind's own theme variables do. Bare
	// `shadow` reads `DEFAULT`, the one uppercase token name the engine emits.
	[
		"no @shadow token for the class, which inlines its value",
		SHADOWS,
		["shadow"],
		[],
		["--shadow-DEFAULT:", "--shadow-md:"],
		["--ri-shadow: 0 1px 3px var(--ri-shadow-color, oklch(0 0 0 / 0.1))"],
	],
	[
		"no @shadow token no one references",
		SHADOWS,
		["shadow-md"],
		[],
		["--shadow-md:", "--shadow-DEFAULT:"],
		[".shadow-md"],
	],
	[
		"no @shadow token for a compile that reads none",
		"@shadow { md: 0 4px 8px black; }",
		[],
		[],
		["--shadow-md:"],
	],
	[
		// The tokens are still the public API.
		"a @shadow token the project's CSS reads",
		"@shadow { md: 0 4px 6px oklch(0 0 0 / 0.1); lg: 0 8px 12px oklch(0 0 0 / 0.1); }\n.card { box-shadow: var(--shadow-md); }",
		[],
		["--shadow-md:"],
		["--shadow-lg:"],
	],
	[
		// An alias stores the literal `var(--shadow-md)`, a whole-layer var() the
		// colour rewriter leaves alone, so the reference survives and the token with it.
		"a @shadow token an alias the class reads names",
		"@shadow { md: 0 4px 6px oklch(0 0 0 / 0.1); card: shadow-md; }",
		["shadow-card"],
		["--shadow-md:"],
		[],
		["--ri-shadow: var(--shadow-md)"],
	],
	[
		// Written alone, the alias would leave its reference dangling.
		"a @shadow alias the project's CSS reads, and the token it names",
		"@shadow { md: 0 4px 8px black; alias: shadow-md; lg: 0 8px 16px black; }\n.x { box-shadow: var(--shadow-alias); }",
		[],
		["--shadow-alias: var(--shadow-md);", "--shadow-md: 0 4px 8px black;"],
		["--shadow-lg:"],
	],

	// A colour. Explicit and pair colours used to emit unconditionally, so the
	// Tailwind preset added all 286 of its stops to `:root` on a page that used
	// two; pruning them is a reachability closure, since a surviving entry's own
	// value can name other colours, transitively.
	[
		"no explicit colour nothing references",
		"@color { surface: oklch(0.98 0.01 260); unused: oklch(0.5 0.1 200); }",
		["bg-surface"],
		["--color-surface:"],
		["--color-unused:"],
	],
	[
		"no pair colour nothing references",
		"@color { kept: oklch(0.9 0 0) / oklch(0.2 0 0); gone: oklch(0.9 0 0) / oklch(0.2 0 0); }",
		["bg-kept"],
		["--color-kept:"],
		["--color-gone:"],
	],
	[
		"the stops a pair colour's halves are written as",
		"@color { brand: 0.18 330; surface: brand-100 / brand-900; }",
		["bg-surface"],
		["--color-brand-100:", "--color-brand-900:"],
		[],
	],
	[
		// `var(--color-surface)` has no stop, which is why the name set exists.
		"a colour only the project's CSS reads, with no stop to go on",
		"@color { surface: oklch(0.98 0.01 260); unused: oklch(0.5 0.1 200); }\nbody { background: var(--color-surface); }",
		[],
		["--color-surface:"],
		["--color-unused:"],
	],
	[
		"a colour only a var() fallback reads",
		"@color { foo: oklch(0.5 0 0); unused: oklch(0.5 0.1 200); }\n.y { color: var(--color-foo, red); }",
		[],
		["--color-foo:"],
		["--color-unused:"],
	],
	[
		"what a colour's value names, transitively",
		"@color {\n\tbase: 0.18 330;\n\tmid: color-mix(in oklab, var(--color-base-500) 50%, transparent);\n\ttop: color-mix(in oklab, var(--color-mid) 50%, white);\n\tunused: oklch(0.5 0.1 200);\n}",
		["text-top"],
		["--color-top:", "--color-mid:", "--color-base-500:"],
		["--color-unused:"],
	],
	[
		// The one reference shape the closure could not see, until `surface/50` expanded.
		"the colour a bare-name /alpha value names",
		"@color { surface: oklch(0.98 0.01 250); soft: surface/50; }",
		["bg-soft"],
		[
			"--color-soft: color-mix(in oklab, var(--color-surface) 50%, transparent);",
			"--color-surface:",
		],
		[],
	],
	[
		"the generative stop an explicit colour is written as, while the colour is",
		STOP_COLOR,
		["bg-background"],
		["--color-background: var(--color-theme-22)", "--color-theme-22:"],
		[],
	],
	[
		// Forcing `theme-22` for a `background` nobody uses would leak back in
		// exactly what pruning removed.
		"neither an explicit colour nothing reads nor the stop it is written as",
		STOP_COLOR,
		["flex"],
		[],
		["--color-background:", "--color-theme-22:"],
	],
	[
		"the colour a @shadow token's value names, through the inlined utility value",
		`${BRAND_COLOR}@shadow { glow: 0 0 8px var(--color-brand-500); }`,
		["shadow-glow"],
		["--color-brand-500:"],
		[],
		["var(--ri-shadow-color, var(--color-brand-500))"],
	],
	[
		"the colour a @keyframes body names",
		"@color { surface: oklch(0.98 0.01 260); }\n@animate { blink { animation: blink 1s linear infinite; @keyframes blink { from { background: var(--color-surface); } to { background: white; } } } }",
		["animate-blink"],
		["--color-surface:"],
		[],
	],
	[
		"the colour an @register initial value names",
		'@color { surface: oklch(0.98 0.01 250); }\n@register --tone { syntax: "*"; inherits: false; initial-value: var(--color-surface); }',
		["flex"],
		["--color-surface:"],
		[],
		["initial-value: var(--color-surface)"],
	],

	// An alias emits `--color-<alias>-<n>: var(--color-<source>-<n>)`. Used only
	// through the alias, the source's stop used to be pruned, and the alias
	// pointed at a variable that never existed — a utility that renders nothing,
	// with no warning on any surface.
	[
		"the source stop an alias reads, used only through the alias",
		COLOR_ALIAS,
		["bg-accent-500"],
		["--color-accent-500: var(--color-brand-500);", "--color-brand-500:"],
		[],
	],
	[
		"the stop the alias uses, not stop 500",
		COLOR_ALIAS,
		["bg-accent-700"],
		["--color-brand-700:"],
		["--color-brand-500:"],
	],
	[
		// Each link emits its own var(), so a stop missing anywhere breaks the chain.
		"every hop of an alias chain",
		"@color { brand: 0.18 330; mid: brand; accent: mid; }",
		["bg-accent-500"],
		[
			"--color-accent-500: var(--color-mid-500);",
			"--color-mid-500: var(--color-brand-500);",
			"--color-brand-500:",
		],
		[],
	],
	[
		// The alias pass used to finish before the explicit values were read, so
		// `accent` never learned it needed `brand-500`.
		"the whole chain of an alias an explicit value reaches",
		"@color { brand: 0.18 330; accent: brand; card: accent-500; }",
		["bg-card"],
		[
			"--color-card: var(--color-accent-500);",
			"--color-accent-500: var(--color-brand-500);",
			"--color-brand-500:",
		],
		[],
	],
	[
		"neither an alias nothing uses nor its source",
		COLOR_ALIAS,
		["flex"],
		[],
		["--color-accent-", "--color-brand-"],
	],
	[
		"the source an explicit alias names",
		EXPLICIT_ALIAS,
		["bg-accent"],
		["--color-accent: var(--color-surface);", "--color-surface:"],
		[],
	],
	[
		"neither an explicit alias nothing uses nor its source",
		EXPLICIT_ALIAS,
		["flex"],
		[],
		["--color-accent", "--color-surface"],
	],
	[
		// A bare alias is named, not stopped, so it is kept alive by name, and it
		// drags its source along, or the reference dangles.
		"a stop-less alias, where the chain ends somewhere non-generative, and its source",
		"@color { ink-ish: #123456; accent: ink-ish; }",
		["bg-accent"],
		["--color-accent: var(--color-ink-ish);", "--color-ink-ish: #123456;"],
		[],
	],

	// An inline palette and the [data-theme] overrides that read it: the
	// overrides alias `--color-theme-<n>` to `var(--color-<name>-<n>)`, so those
	// stops reach `:root` even when only `theme-<n>` classes are used.
	[
		"the stops a [data-theme] override reads",
		INLINE_PALETTE,
		["bg-theme-500"],
		["--color-ocean-500:"],
		[],
		['[data-theme="ocean"]', "--color-theme-500: var(--color-ocean-500)"],
	],
	[
		"no inline palette stop when no theme stop is used",
		INLINE_PALETTE,
		["flex"],
		[],
		["--color-ocean-"],
	],

	// The fluid bounds.
	[
		"the bounds of each family and named range @fluid declares",
		"@fluid text { min: 24rem; max: 90rem; }\n@fluid spacing { min: 18rem; max: 72rem; }\n@fluid compact { min: 20rem; max: 48rem; }",
		[],
		[
			"--fluid-text-min: 24rem;",
			"--fluid-text-max: 90rem;",
			"--fluid-spacing-min: 18rem;",
			"--fluid-spacing-max: 72rem;",
			"--fluid-compact-min: 20rem;",
			"--fluid-compact-max: 48rem;",
		],
		[],
	],
	[
		"no bounds for a family @fluid leaves out, whatever the compile read",
		"@text { base: 1rem, 1.5; }",
		["text-base", "bg-theme-500"],
		["--color-theme-500:"],
		["--fluid-text-min:", "--fluid-spacing-min:"],
	],

	// `:root` is closed over what the stylesheet reads, and an emitted token is
	// itself a reader: a token's value, a text size's leading, an animation's
	// shorthand and its keyframes body can each name a token of another family.
	// An animation timed by a pruned `var(--duration-slow)` is invalid at
	// computed-value time, and the whole shorthand drops.
	[
		"the @duration and @ease tokens an @animate shorthand reads",
		"@preflight off;\n@duration { slow: 900ms; fast: 100ms; }\n@ease { spring: cubic-bezier(0.16, 1, 0.3, 1); }\n@animate { shimmer { animation: var(--duration-slow) var(--ease-spring) infinite; @keyframes shimmer { to { opacity: 1; } } } }",
		["animate-shimmer"],
		[
			"--animate-shimmer: shimmer var(--duration-slow) var(--ease-spring) infinite;",
			"--duration-slow: 900ms;",
			"--ease-spring: cubic-bezier(0.16, 1, 0.3, 1);",
		],
		["--duration-fast"],
	],
	[
		"the tokens an @animate keyframes body reads",
		"@preflight off;\n@opacity { dim: 40%; }\n@blur { soft: 6px; }\n@animate { pop { animation: 1s ease both; @keyframes pop { from { opacity: var(--opacity-dim); filter: blur(var(--blur-soft)); } to { opacity: 1; } } } }",
		["animate-pop"],
		["--opacity-dim: 40%;", "--blur-soft: 6px;"],
		[],
	],
	[
		"the @leading token a text size's line height reads",
		"@preflight off;\n@leading { snug: 1.3; loose: 2; }\n@text { body: 1rem, var(--leading-snug); }",
		["text-body"],
		["--text-body-leading: var(--leading-snug);", "--leading-snug: 1.3;"],
		["--leading-loose"],
	],
	[
		"a token another token of its own family reads, transitively",
		"@preflight off;\n@duration { base: 100ms; mid: calc(var(--duration-base) * 2); slow: calc(var(--duration-mid) * 3); idle: 1s; }\n.x { transition-duration: var(--duration-slow); }",
		[],
		[
			"--duration-slow: calc(var(--duration-mid) * 3);",
			"--duration-mid: calc(var(--duration-base) * 2);",
			"--duration-base: 100ms;",
		],
		["--duration-idle"],
	],
	[
		"the token a colour's value reads, across families",
		"@preflight off;\n@opacity { veil: 40%; }\n@color { scrim: color-mix(in oklab, black var(--opacity-veil), transparent); }\n.x { background: var(--color-scrim); }",
		[],
		["--opacity-veil: 40%;"],
		[],
	],
	[
		"the token an arbitrary variant's own declarations read",
		`@preflight off;\n${BRAND_COLOR}`,
		["[&[data-t='x']]:text-brand-500", "[@media(width>=1px)]:text-brand-500"],
		["--color-brand-500:"],
		[],
	],
];

describe("what the token layer writes", () => {
	it.each(DEMAND)("%s", async (_why, css, classes, writes, omits, elsewhere = []) => {
		const compiled = await compileStylesheet(css, classes);
		const root = rootSection(compiled);
		for (const text of writes) expect(root, "the :root section").toContain(text);
		const rest = compiled.css.replace(root, "");
		for (const text of elsewhere) expect(rest, "outside :root").toContain(text);
		for (const text of omits) expect(compiled.css).not.toContain(text);
	});

	it("writes nothing for a circular alias chain, rather than two variables naming each other", async () => {
		// RI-1107 warns but leaves the colours in the theme, so every consumer has
		// to survive them.
		const compiled = await compileStylesheet("@color { a: b; b: a; }", ["bg-a-500"]);
		expect(compiled.codes).toContain("RI-1107");
		expect(rootSection(compiled)).not.toContain("--color-a");
		expect(rootSection(compiled)).not.toContain("--color-b");
	});

	it("keeps no token for a class that emits no rule", async () => {
		// Tokens are read from the rule a class emits. They used to be read from
		// its declarations before its variants resolved, so a class dropped for an
		// unknown variant still wrote its tokens to `:root`.
		const compiled = await compileStylesheet(`@preflight off;\n${BRAND_COLOR}`, [
			"nope:text-brand-500",
		]);
		expect(compiled.codes).toEqual(["RI-1004"]);
		expect(rootSection(compiled)).not.toContain("--color-brand-500");
	});

	it("keeps no token for a var() that only a selector spells", async () => {
		// A selector never reads a custom property: `[data-t='var(--color-card-2x-400)']`
		// matches an attribute whose value is that literal text. Reading demand from
		// the rule's full serialization wrote the variable to a `:root` nothing
		// referenced, and made the build complain about the contrast of a palette
		// stop nobody used — for a class whose only declaration is `display: flex`.
		const compiled = await compileStylesheet(
			"@preflight off;\n@color { card-2x: 0.1 100; }\n@duration { slow: 900ms; }",
			["[&[data-t='var(--color-card-2x-400)']]:flex", "[&[data-t='var(--duration-slow)']]:flex"],
		);
		expect(compiled.css).toContain("display: flex;");
		expect(rootSection(compiled)).not.toContain("--color-card-2x-400");
		expect(rootSection(compiled)).not.toContain("--duration-slow");
		expect(compiled.codes).toEqual([]);
	});
});

/**
 * The `[data-theme]` blocks and the `:root` palette stops are two halves of
 * one mechanism, and they used to be computed from different inputs. A
 * `theme-<n>` demanded by a value got its declaration but no override block,
 * so it silently stopped following `data-theme`; feeding the other input
 * instead emitted a palette stop no block ever read. Both now read the same
 * effective stops, so the two directions are asserted together.
 */
describe("an inline palette's stops and the [data-theme] blocks that read them", () => {
	async function themeParity(classNames: string[]): Promise<{ stops: string[]; refs: string[] }> {
		const { css } = await compileStylesheet(
			"@color { theme: 0 0; punchy { ramp: 0.18 30; data-theme: true; } hairline: theme-282/52; }",
			classNames,
		);
		return {
			// Every inline-palette stop that reached :root.
			stops: [...css.matchAll(/--color-punchy-(\d+):/g)].map((m) => m[1]).sort(),
			// Every inline-palette stop an override block reads.
			refs: [...css.matchAll(/var\(--color-punchy-(\d+)\)/g)].map((m) => m[1]).sort(),
		};
	}

	it("emits a [data-theme] block for a theme stop demanded by a value", async () => {
		// `hairline: theme-282/52` is the only thing asking for stop 282.
		const { stops, refs } = await themeParity(["bg-hairline"]);
		expect(stops).toEqual(["282"]);
		expect(refs).toEqual(["282"]);
	});

	it("keeps palette stops and override blocks in step for both kinds of demand", async () => {
		const { stops, refs } = await themeParity(["bg-hairline", "bg-theme-500"]);
		expect(stops).toEqual(["282", "500"]);
		expect(refs).toEqual(stops);
	});

	it("emits neither when nothing asks for a theme stop", async () => {
		const { stops, refs } = await themeParity(["flex"]);
		expect(stops).toEqual([]);
		expect(refs).toEqual([]);
	});
});

/**
 * An animation's keyframes are what its variable names, so they follow the
 * variable. They used to be emitted only for a scanned class literally spelled
 * `animate-<name>`, so every other reader of the variable got an animation
 * that named keyframes the stylesheet did not have.
 */
describe("an animation's keyframes follow its variable", () => {
	const ANIMATE =
		"@animate { shimmer { animation: 2s linear infinite; @keyframes shimmer { from { opacity: 0; } to { opacity: 1; } } } }";

	const build = (css: string, classNames: string[] = []) =>
		compileStylesheet(`@preflight off;\n${ANIMATE}\n${css}`, classNames);

	it("emits them for the project's own CSS reading the variable", async () => {
		const result = await build(".loader { animation: var(--animate-shimmer); }");
		expect(result.css).toContain("--animate-shimmer: shimmer 2s linear infinite;");
		expect(result.css).toContain("@keyframes shimmer {");
	});

	it("emits them for --theme() naming the variable", async () => {
		const result = await build(".loader { animation: --theme(--animate-shimmer); }");
		expect(result.css).toContain("@keyframes shimmer {");
	});

	it("emits them for a custom utility reading the variable, while it is used", async () => {
		const css = "@utility spinner { animation: var(--animate-shimmer); }";
		expect((await build(css, ["spinner"])).css).toContain("@keyframes shimmer {");
		expect((await build(css, ["flex"])).css).not.toContain("@keyframes shimmer");
	});

	it("emits them for the important spelling of the class", async () => {
		const result = await build("", ["animate-shimmer!"]);
		expect(result.css).toContain("animation: var(--animate-shimmer) !important;");
		expect(result.css).toContain("@keyframes shimmer {");
	});

	it("emits them once, and none for an animation nothing reads", async () => {
		const result = await build(".loader { animation: var(--animate-shimmer); }", [
			"animate-shimmer",
			"hover:animate-shimmer",
		]);
		expect(result.css.match(/@keyframes shimmer/g)).toHaveLength(1);
		expect((await build("", ["flex"])).css).not.toContain("@keyframes shimmer");
	});
});

/**
 * `@color` accepts any `[\w-]+` key, and a generative palette's stops are read
 * as `var(--color-<name>-<stop>)`. The stop used to be split off by a hue
 * grammar narrower than the keys it had to read, so a palette named `brand_2`,
 * `card-2x` or `accent-2` had every stop pruned while its classes still read
 * them.
 */
describe("the stops of every palette name @color accepts", () => {
	it("are kept where classes and the project's CSS read them", async () => {
		const result = await compileStylesheet(
			"@preflight off;\n@color { brand_2: 0.18 330; card-2x: 0.1 100; accent-2: 0.12 40; Upper: 0.1 10; }\n.a { color: var(--color-brand_2-500); border-color: var(--color-card-2x-400); }",
			["text-brand_2-600", "text-card-2x-100", "bg-accent-2-500"],
		);
		for (const stop of [
			"brand_2-600",
			"brand_2-500",
			"card-2x-100",
			"card-2x-400",
			"accent-2-500",
		]) {
			expect(result.css).toMatch(new RegExp(`--color-${stop}:\\s*light-dark\\(`));
		}
		expect(result.css).not.toContain("--color-Upper");
	});
});
