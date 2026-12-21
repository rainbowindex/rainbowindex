/**
 * The shadow families (`shadow-*`, `inset-shadow-*`, `text-shadow-*`) and the
 * rings (`ring-*`, `inset-ring-*`, `ring-offset-*`): src/utilities/effects/shadows.ts.
 * The rings share the shadows' resolver and their `box-shadow` chain, so they
 * are tested together.
 */

import { describe, expect, it, test } from "vitest";
import { DEFAULT_SHADOWS } from "../../../src/theme/elevation.js";
import { alphaSlotOf } from "../../../src/utilities/color-slots.js";
import { MULTIPLIED_COLOR_SLOTS } from "../../../src/utilities/effects/shadow-slots.js";
import { BOX_SHADOW, bakedAlpha, shadowColor } from "../../helpers/fixtures/emitted.js";
import { offered } from "../../helpers/engine/offered.js";
import { declsOf } from "../../helpers/engine/resolve.js";
import { emits } from "../../helpers/engine/emits.js";
import { themeOf } from "../../helpers/engine/theme.js";

/** A theme colour, for the classes that read one. */
const palette = themeOf("@color { error: 0.35 32; }");

/**
 * A ring width, written into the ring slot. The inset flag and the offset
 * width are read at use time, so every width carries slots for them whether or
 * not `ring-inset` / `ring-offset-*` appear anywhere — the rule is emitted
 * before either is known. Both fallbacks are inert on their own: an unset flag
 * contributes nothing and `calc(1px + 0px)` is 1px.
 */
const ring = (width: string) => ({
	"--ri-ring-shadow": `var(--ri-ring-inset,) 0 0 0 calc(${width} + var(--ri-ring-offset-width, 0px)) var(--ri-ring-color, currentColor)`,
	"box-shadow": BOX_SHADOW,
});

/**
 * An inset-ring width. The family is always inset and can never be offset, so
 * it takes the literal prefix and the bare width: no flag slot, no offset slot.
 * The two ring families share one resolver, and a flag flipped the wrong way
 * would be invisible until a ring-offset class appeared elsewhere on the page.
 */
const insetRing = (width: string) => ({
	"--ri-inset-ring-shadow": `inset 0 0 0 ${width} var(--ri-inset-ring-color, currentColor)`,
	"box-shadow": BOX_SHADOW,
});

/** The offset layer: its width slot, and the layer reading it. */
const ringOffset = (width: string) => ({
	"--ri-ring-offset-width": width,
	"--ri-ring-offset-shadow":
		"var(--ri-ring-inset,) 0 0 0 var(--ri-ring-offset-width, 0px) var(--ri-ring-offset-color, #fff)",
});

describe("the elevation shadows a theme ships", () => {
	it.each(Object.keys(DEFAULT_SHADOWS))(
		"shadow-%s resolves with no directive, into the shadow slot",
		(step) => {
			const decls = declsOf(`shadow-${step}`);
			expect(decls?.["box-shadow"]).toBe(BOX_SHADOW);
			expect(decls?.["--ri-shadow"]).toContain("light-dark(");
		},
	);

	it("gives every layer the colour slot, with its light-dark pair as the fallback", () => {
		expect(declsOf("shadow-px")?.["--ri-shadow"]).toBe(
			[
				"inset 0 1px 0 0 var(--ri-shadow-color, light-dark(oklch(1 0 0 / 0), oklch(1 0 0 / 0.08)))",
				"inset 0 0 0 1px var(--ri-shadow-color, light-dark(oklch(1 0 0 / 0), oklch(1 0 0 / 0.06)))",
				"0 0 0 1px var(--ri-shadow-color, light-dark(oklch(0 0 0 / 0.06), oklch(0 0 0 / 0)))",
			].join(", "),
		);
	});

	it("takes a /alpha on every layer's pair", () => {
		const shadow = declsOf("shadow-1/50")?.["--ri-shadow"] ?? "";
		expect(shadow).toContain(
			`0 1px 1px -0.5px ${bakedAlpha("light-dark(oklch(0 0 0 / 0.06), oklch(0 0 0 / 0.3))", "50%")}`,
		);
	});

	it("is a scale `@shadow` merges onto: an entry replaces a step, `initial` removes one", () => {
		const theme = themeOf("@shadow { px: 0 0 0 1px red; 7: initial; md: 0 4px 8px black; }");
		expect(declsOf("shadow-px", theme)?.["--ri-shadow"]).toBe(
			"0 0 0 1px var(--ri-shadow-color, red)",
		);
		expect(declsOf("shadow-7", theme)).toBeNull();
		expect(declsOf("shadow-6", theme)).not.toBeNull();
		expect(declsOf("shadow-md", theme)).not.toBeNull();
	});

	it("takes a step's name escaped, the spelling a formatter can read", () => {
		const theme = themeOf("@shadow { \\37 : initial; \\31 -inset: 0 0 0 1px red; }");
		expect(declsOf("shadow-7", theme)).toBeNull();
		expect(declsOf("shadow-1-inset", theme)?.["--ri-shadow"]).toBe(
			"0 0 0 1px var(--ri-shadow-color, red)",
		);
	});
});

describe("the colour slots the engine multiplies", () => {
	test.each([...MULTIPLIED_COLOR_SLOTS])(
		"%s is the slot a shadow family's colour class writes, times its alpha slot",
		(slot) => {
			// `--ri-shadow-color` is the `shadow` family's, and so on.
			const root = slot.slice("--ri-".length, -"-color".length);
			expect(declsOf(`${root}-[red]`)).toEqual({
				[slot]: expect.stringContaining(`var(${alphaSlotOf(slot)}, 100%)`),
			});
		},
	);
});

describe("shadow families", () => {
	// Each class sets the family's layer.
	emits(
		[
			// A size writes its layer into the family slot and composes the chain.
			["shadow-none", { "--ri-shadow": "0 0 #0000", "box-shadow": BOX_SHADOW }],
			[
				// The colour slot goes into an arbitrary shadow too, so
				// `shadow-[…] shadow-blue-500` tints it the way it tints a named one.
				"shadow-[0_0_10px_red]",
				{ "--ri-shadow": "0 0 10px var(--ri-shadow-color, red)", "box-shadow": BOX_SHADOW },
			],
			[
				"shadow-[length:var(--my-shadow)]",
				{ "--ri-shadow": "var(--my-shadow)", "box-shadow": BOX_SHADOW },
			],
			["inset-shadow-none", { "--ri-inset-shadow": "inset 0 0 #0000", "box-shadow": BOX_SHADOW }],
			[
				"inset-shadow-[inset_0_1px_2px_red]",
				{
					"--ri-inset-shadow": "inset 0 1px 2px var(--ri-inset-shadow-color, red)",
					"box-shadow": BOX_SHADOW,
				},
			],
			// text-shadow is its own property: no chain.
			["text-shadow-none", { "text-shadow": "none" }],
			[
				"text-shadow-[0_1px_2px_red]",
				{ "text-shadow": "0 1px 2px var(--ri-text-shadow-color, red)" },
			],
			["text-shadow-[var(--c)]", { "text-shadow": "var(--c)" }],
		],
		palette,
	);

	// Each class sets only the family's colour slot.
	emits(
		[
			// A colour, a theme colour or a `color:` hint sets the colour slot only.
			["shadow-[#ff0000]", { "--ri-shadow-color": shadowColor("#ff0000") }],
			["shadow-error-500", { "--ri-shadow-color": shadowColor("var(--color-error-500)") }],
			["shadow-[color:var(--my-color)]", { "--ri-shadow-color": shadowColor("var(--my-color)") }],
			[
				"inset-shadow-[#00f]",
				{ "--ri-inset-shadow-color": shadowColor("#00f", "--ri-inset-shadow-alpha") },
			],
			// Each family has its own colour slot, so a text shadow is tinted apart from a box shadow.
			["text-shadow-inherit", { "--ri-text-shadow-color": "inherit" }],
			[
				"text-shadow-[#00f]",
				{ "--ri-text-shadow-color": shadowColor("#00f", "--ri-text-shadow-alpha") },
			],
			[
				"text-shadow-error-500",
				{
					"--ri-text-shadow-color": shadowColor("var(--color-error-500)", "--ri-text-shadow-alpha"),
				},
			],
		],
		palette,
	);

	// Only the elevation shadows ship (above): any other named size, Tailwind's
	// included, resolves once `@shadow` defines it.
	emits(
		["shadow", "shadow-lg", "inset-shadow-md", "text-shadow-md"].map((cls) => [cls, null] as const),
		palette,
	);

	// `shadow-initial` unsets the family's colour so the shadow value's own
	// baked-in colour applies again — the use is `shadow-red-500 dark:shadow-initial`.
	// `initial` is not a general colour keyword, though: the drop shadow and the
	// rings share the readings and stay unknown, because Tailwind has none of them.
	emits([
		["shadow-initial", { "--ri-shadow-color": "initial" }],
		["inset-shadow-initial", { "--ri-inset-shadow-color": "initial" }],
		["text-shadow-initial", { "--ri-text-shadow-color": "initial" }],
		["drop-shadow-initial", null],
		["ring-initial", null],
		["inset-ring-initial", null],
	]);
});

describe("rings", () => {
	emits(
		[
			["ring", ring("1px")],
			["ring-2", ring("2px")],
			["ring-[3px]", ring("3px")],
			["inset-ring", insetRing("1px")],
			["inset-ring-2", insetRing("2px")],
			// No `box-shadow` on an offset width. The offset layer joins a chain some
			// other class composes; claiming the shorthand here would let
			// `ring-offset-2` dominate the `ring-2` doing the visible work.
			["ring-offset-2", ringOffset("2px")],
			["ring-offset-[2rem]", ringOffset("2rem")],
			// A colour sets the family's colour slot and nothing else.
			["ring-error-500", { "--ri-ring-color": "var(--color-error-500)" }],
			["ring-current", { "--ri-ring-color": "currentColor" }],
			["inset-ring-[#0f0]", { "--ri-inset-ring-color": "#0f0" }],
			["ring-offset-white", { "--ri-ring-offset-color": "oklch(1 0 0)" }],
			["ring-inset", { "--ri-ring-inset": "inset" }],
		],
		palette,
	);

	describe("reads ring-inset as a theme colour named inset before the flag", () => {
		// The keyword is answered only after the colour lookup declines, so a
		// project that names a colour `inset` keeps `ring-inset` as that colour —
		// the order the ring reading in src/merge/resolve.ts uses, so the two
		// layers agree about what the class means.
		emits(
			[["ring-inset", { "--ri-ring-color": "var(--color-inset)" }]],
			themeOf("@color { inset: #123456; }"),
		);
	});

	// A width takes no `/modifier` — no colour in it to set an alpha on — while
	// a colour takes its alpha, each read by the one own value the row states.
	emits([
		["ring-[3px]/20", null],
		["ring-2/50", null],
		["ring-(--x)/50", { "--ri-ring-color": "color-mix(in oklab, var(--x) 50%, transparent)" }],
		["ring-[var(--x)]", { "--ri-ring-color": "var(--x)" }],
	]);

	it("gives ring-offset- the first refusal on a name, not the sole claim to it", () => {
		// A theme may name a colour `offset-blue`, and then `ring-offset-blue` is a
		// ring colour wearing the longer prefix: the offset family answers first
		// and the name falls through to the ring when it cannot.
		expect(
			declsOf("ring-offset-blue", themeOf("@color { offset-blue: oklch(0.6 0.18 250); }")),
		).toEqual({
			"--ri-ring-color": "var(--color-offset-blue)",
		});
		// With `blue` itself named, the offset family makes sense of it and keeps it.
		expect(declsOf("ring-offset-blue", themeOf("@color { blue: oklch(0.6 0.18 250); }"))).toEqual({
			"--ri-ring-offset-color": "var(--color-blue)",
		});
		// A name neither family explains is no class, rather than something invented.
		expect(declsOf("ring-offset-zzz", palette)).toBeNull();
	});
});

describe("the bare root reads its scale's DEFAULT entry, and no other", () => {
	const mdOnly = themeOf("@shadow { md: 0 4px 6px -1px rgb(0 0 0 / 0.1); }");
	const withDefault = themeOf(
		"@shadow { DEFAULT: 0 1px 3px 0 rgb(0 0 0 / 0.1); md: 0 4px 6px -1px rgb(0 0 0 / 0.1); }",
	);

	describe("bare `shadow` and `shadow/20` are nothing without a DEFAULT, as `rounded` and `blur` are", () => {
		// The shadow alone used to fall back to `md`, which no document names and
		// the enumeration never offered.
		emits(
			[
				["shadow", null],
				["shadow/20", null],
			],
			mdOnly,
		);
		it("and the bare class is not offered", () => {
			expect(declsOf("shadow-md", mdOnly)).not.toBeNull();
			expect(offered(mdOnly).names.has("shadow")).toBe(false);
		});
	});

	describe("the DEFAULT answers the bare root and its modifier, and the bare class is offered", () => {
		emits(
			[
				[
					"shadow",
					{
						"--ri-shadow": "0 1px 3px 0 var(--ri-shadow-color, rgb(0 0 0 / 0.1))",
						"box-shadow": BOX_SHADOW,
					},
				],
				[
					"shadow/20",
					{
						"--ri-shadow-alpha": "20%",
						"--ri-shadow": `0 1px 3px 0 ${bakedAlpha("rgb(0 0 0 / 0.1)", "20%")}`,
						"box-shadow": BOX_SHADOW,
					},
				],
			],
			withDefault,
		);
		it("offers it", () => {
			expect(offered(withDefault).names.has("shadow")).toBe(true);
		});
	});
});
