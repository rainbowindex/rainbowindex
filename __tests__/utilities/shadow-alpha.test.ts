/**
 * A shadow size's `/alpha` (utilities/effects/shadows.ts). Tailwind 4.1+ reads
 * `shadow-md/20` as "this size at 20% opacity", and so does this engine, by the
 * same route: the size writes the family's alpha slot and bakes the alpha
 * into its own colour, and a colour class beside it reads the slot inside its
 * own color-mix (utilities/effects/shadow-slots.ts). The slots' registrations are
 * engine/support-blocks.test.ts's.
 */

import { describe, expect, it, test } from "vitest";
import { resolvePropsWith } from "../../src/merge/resolve.js";
import { acceptsBareModifier } from "../../src/vocabulary/roots.js";
import { parsed } from "../helpers/css-parse.js";
import { BOX_SHADOW, colorMix, shadowColor } from "../helpers/emitted.js";
import { riFor, snapshotOf } from "../helpers/merge.js";
import { declsOf } from "../helpers/resolve.js";
import { emits } from "../helpers/rows.js";
import { compileClasses } from "../helpers/rules.js";
import { defaultTheme, themeOf, withFixtures } from "../helpers/theme.js";
import { sweepRoots } from "../helpers/roots.js";

/** What a size's `/alpha` bakes into a layer's colour: a relative colour over it. */
const baked = (color: string, alpha: string) =>
	`var(--ri-shadow-color, oklab(from ${color} l a b / ${alpha}))`;

const theme = withFixtures(
	["scales"],
	themeOf(
		"@shadow { DEFAULT: 0 1px 3px rgb(0 0 0 / 0.1); md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1); flat: 0 1px 2px red; alias: var(--shadow-md); }\n@opacity { faint: 15%; }",
	),
);

describe("a /alpha on a shadow size sets the shadow's alpha", () => {
	// The alpha slot comes first, then the size with the alpha baked into each
	// layer. Two declarations carry the alpha: the family's slot, which a colour
	// class beside it multiplies by, and the baked colour each layer falls back
	// to when no colour class does. Tailwind 4.3.3 emits the pair. An arbitrary
	// shadow with a modifier reads the same way, as a shadow and not as a colour:
	// read as the colour, `/50` would write `--ri-shadow-color: color-mix(in
	// oklab, 0 1px 2px red 50%, transparent)` — invalid CSS, which the browser
	// drops.
	emits(
		[
			[
				"shadow-md/20",
				{
					"--ri-shadow-alpha": "20%",
					"--ri-shadow": `0 4px 6px -1px ${baked("rgb(0 0 0 / 0.1)", "20%")}, 0 2px 4px -2px ${baked("rgb(0 0 0 / 0.1)", "20%")}`,
					"box-shadow": BOX_SHADOW,
				},
			],
			[
				"shadow-[0_1px_2px_red]/50",
				{
					"--ri-shadow-alpha": "50%",
					"--ri-shadow": `0 1px 2px ${baked("red", "50%")}`,
					"box-shadow": BOX_SHADOW,
				},
			],
		],
		theme,
	);

	it("reaches a shadow colour beside it through the family's alpha slot", () => {
		const { css } = compileClasses(["shadow-md/20", "shadow-theme-500"], theme);
		expect(css).toContain("--ri-shadow-alpha: 20%");
		expect(css).toContain(`--ri-shadow-color: ${shadowColor("var(--color-theme-500)")}`);
	});

	it("multiplies a shadow colour's own alpha by the size's", () => {
		// `shadow-md/20 shadow-theme-500/50` is the colour at 10%, as Tailwind
		// paints it: the alpha slot makes the two multiply, color-mix inside
		// color-mix. Evaluated by lightningcss on the literal forms, 0.5 × 0.2.
		const { css } = compileClasses(["shadow-md/20", "shadow-theme-500/50"], theme);
		expect(css).toContain(
			`--ri-shadow-color: ${shadowColor(colorMix("var(--color-theme-500)", "50%"))}`,
		);
		expect(css).toContain("--ri-shadow-alpha: 20%");
		const mixed = parsed(
			`a { color: ${shadowColor(colorMix("red", "50%")).replace("var(--ri-shadow-alpha, 100%)", "20%")} }`,
		);
		expect(mixed).toContain("/ .1");
	});

	test.each([
		["shadow-md/20", "20%"],
		["shadow-md/[0.2]", "20%"],
		["shadow-md/[20%]", "20%"],
		["shadow-md/faint", "15%"],
		["shadow-md/(--o)", "var(--o)"],
		// Replacing an alpha is not multiplying one, so 100 is not the identity:
		// the size bakes 10% and `/100` asks for the colour at full strength.
		["shadow-md/100", "100%"],
		["shadow-md/0", "0%"],
	])("%s reads its alpha as %s", (cls, alpha) => {
		const decls = declsOf(cls, theme);
		expect(decls?.["--ri-shadow-alpha"]).toBe(alpha);
		expect(decls?.["--ri-shadow"]).toContain(`l a b / ${alpha})`);
	});

	test.each([
		// An unreadable modifier emits nothing, as it does on a colour: a shadow at
		// an opacity nobody asked for is the failure a person does not notice.
		"shadow-md/50x",
		"shadow-md/abc",
		"shadow-md/(foo)",
		// Neither reset carries a colour for an alpha to reach.
		"shadow-none/50",
		"shadow-initial/50",
		// An `@shadow` entry that is a bare alias has no colour in it either.
		"shadow-alias/50",
		// A ring's own value is a width, so no ring form takes a modifier —
		// Tailwind 4.3.3 emits nothing for every one of these.
		"ring-2/20",
		"ring-[3px]/20",
		"inset-ring-[2px]/30",
		"ring-offset-[3px]/20",
	])("%s resolves to nothing", (cls) => {
		expect(declsOf(cls, theme)).toBeNull();
	});

	it("tints a one-layer token and an arbitrary value the same way", () => {
		expect(declsOf("shadow-flat/50", theme)?.["--ri-shadow"]).toBe(
			`0 1px 2px ${baked("red", "50%")}`,
		);
		expect(declsOf("shadow-[0_1px_2px_red]/50", theme)?.["--ri-shadow"]).toBe(
			`0 1px 2px ${baked("red", "50%")}`,
		);
	});

	it("emits a relative colour a tool can lower, and reads as a replaced alpha", () => {
		// The relative colour sits over the baked colour rather than over the
		// slot's `var()`, so it is a literal: lightningcss folds it, and the folded
		// value shows the size's own 0.1 replaced by 0.2 rather than multiplied
		// down to 0.02.
		const { css } = compileClasses(["shadow-md/20"], theme);
		expect(parsed(css)).toContain("var(--ri-shadow-color, oklab(0% 0 0 / .2))");
		const targets = { chrome: 96 << 16, safari: (15 << 16) | (4 << 8) };
		expect(() => parsed(css, { minify: true, targets })).not.toThrow();
	});
});

/**
 * `<root>/<modifier>`, with no value between them, is a class only on the
 * roots that say so (vocabulary/roots.ts `acceptsBareModifier`): the bare
 * `shadow/20` is the `@shadow` DEFAULT at an alpha, and a modifier with no
 * value in front of it is never itself the value.
 */
describe("a modifier on the bare root", () => {
	it("reads the bare `shadow/20` as the DEFAULT with an alpha", () => {
		expect(compileClasses(["shadow"], theme).rules).not.toEqual([]);
		expect(declsOf("shadow/20", theme)?.["--ri-shadow"]).toBe(
			`0 1px 3px ${baked("rgb(0 0 0 / 0.1)", "20%")}`,
		);
		// Every modifier spelling the sized form takes, on the bare one.
		expect(declsOf("shadow/faint", theme)?.["--ri-shadow"]).toContain("l a b / 15%");
		expect(declsOf("shadow/[0.2]", theme)?.["--ri-shadow"]).toContain("l a b / 20%");
		expect(declsOf("shadow/(--o)", theme)?.["--ri-shadow"]).toContain("l a b / var(--o)");
		// An unreadable one emits nothing, as `shadow-md/50x` does.
		expect(declsOf("shadow/50x", theme)).toBeNull();
	});

	it("emits nothing for `shadow/[3px]` without a DEFAULT, whose alpha it is not", () => {
		expect(declsOf("shadow/[3px]", defaultTheme())).toBeNull();
	});

	it("gives no other root a modifier as its value", () => {
		// A root handed `z/20` that read `20` as its value would emit
		// `z-index: 20`. Swept over every registered root, with several modifiers
		// per root because what a modifier may be is the root's own business — an
		// alpha for `shadow`, an interpolation method for the gradients, a custom
		// ident for `@container` and the anchors: a root that declares the shape
		// resolves one of them, and a root that does not resolves none.
		const modifiers = ["20", "oklab", "[3px]"];
		const offenders = sweepRoots([""], (root) => {
			const emitting = modifiers.filter(
				(modifier) => compileClasses([`${root}/${modifier}`], theme).rules.length > 0,
			);
			if (acceptsBareModifier(root)) {
				return emitting.length === 0 ? "declares a bare modifier and emits nothing" : null;
			}
			return emitting.length > 0 ? `/${emitting[0]} emitted a rule` : null;
		});
		expect(offenders).toEqual([]);
	});

	it("is claimed for ri() exactly where the engine emits it", () => {
		const ri = riFor();
		// `shadow/20` replaces the size's own alpha, so it dominates the size.
		expect(ri("shadow-md shadow/20")).toBe("shadow/20");
		expect(ri("shadow/20 shadow-md")).toBe("shadow-md");
		// It is the shadow, not the shadow's colour: both survive.
		expect(ri("shadow/20 shadow-red-500")).toBe("shadow/20 shadow-red-500");
		// A root with no bare-modifier form claims nothing for one, so the class
		// that does style the element is kept.
		expect(ri("z-10 z/20")).toBe("z-10 z/20");
		expect(ri("p-4 p/4")).toBe("p-4 p/4");
		const snapshot = snapshotOf();
		expect(resolvePropsWith("shadow/20", snapshot)).toEqual(resolvePropsWith("shadow", snapshot));
		expect(resolvePropsWith("z/20", snapshot)).toEqual([]);
	});
});
