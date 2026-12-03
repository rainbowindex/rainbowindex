/**
 * The colour variables a build writes (theme/emit.ts): a ramp stop as one
 * `light-dark()` of its two appearances, the paper and ink every theme writes,
 * and which entries a stylesheet's demand writes — the shape
 * `colorVariableShape` promises, aliases included.
 */

import { describe, expect, it } from "vitest";
import { type ColorDefinition, DEFAULT_COLORS } from "../../src/theme/colors.js";
import { type DarkModeConfig, DEFAULT_DARK_CONFIG } from "../../src/theme/dark-mode.js";
import { colorDeclarations, generateThemeOverrides } from "../../src/theme/emit.js";
import { appearances } from "../../src/theme/ramp.js";
import {
	FIXTURE_COLORS,
	NEUTRAL,
	SHAPE_COLORS,
	SHAPE_MATRIX,
	VIVID,
	writtenColors,
} from "../helpers/fixture-colors.js";
import { readTheme, themeOf } from "../helpers/theme.js";

describe("a ramp's stops", () => {
	const error = FIXTURE_COLORS.error;
	const off = { ...DEFAULT_DARK_CONFIG, mode: "off" as const };
	const SUFFIXES = [50, 276, 500, 950];
	/** The declarations after the poles: the stops of `error` read at {@link SUFFIXES}. */
	const written = (
		colors: Record<string, ColorDefinition>,
		darkConfig: DarkModeConfig = DEFAULT_DARK_CONFIG,
	) =>
		writtenColors(colors, {
			darkConfig,
			stops: new Map([["error", new Set(SUFFIXES)]]),
			singles: new Set(),
		}).slice(2);

	it("writes a stop as light-dark() of its two appearances, at any suffix", () => {
		expect(written({ error })).toEqual(
			SUFFIXES.map((n) => {
				const sides = appearances(error, n, DEFAULT_DARK_CONFIG);
				return [`--color-error-${n}`, `light-dark(${sides?.light}, ${sides?.dark})`];
			}),
		);
	});

	it("writes the light value alone under mode: off", () => {
		expect(written({ error }, off)).toEqual(
			SUFFIXES.map((n) => [`--color-error-${n}`, appearances(error, n, off)?.light]),
		);
	});

	it("writes a fixed ramp's light value alone, the value it has in every appearance", () => {
		// The light value is the stop itself, the one auto mode writes too. A
		// fixed ramp has no dark side (`appearances`), so the swatch shows none
		// and the stylesheet holds none: `light-dark(L, L)` said the same twice.
		const { light } = appearances(error, 300, DEFAULT_DARK_CONFIG) ?? {};
		const declared = writtenColors(
			{ error: { ...error, dark: { strategy: "fixed" } } },
			{ stops: new Map([["error", new Set([300])]]), singles: new Set() },
		);
		expect(declared).toContainEqual(["--color-error-300", light]);
	});
});

it("writes paper as white in light mode and black in dark, and ink the reverse", () => {
	expect(writtenColors({})).toEqual([
		["--color-paper", "light-dark(oklch(1 0 0), oklch(0 0 0))"],
		["--color-ink", "light-dark(oklch(0 0 0), oklch(1 0 0))"],
	]);
});

describe("colorDeclarations", () => {
	const names = (declarations: readonly (readonly [string, string])[]) =>
		declarations.map(([name]) => name);

	it("writes paper and ink first, and no stop a stylesheet did not read", () => {
		expect(writtenColors(FIXTURE_COLORS)).toEqual(writtenColors({}));
	});

	it("writes exactly the stops a stylesheet read, at any suffix", () => {
		const stops = new Map<string, Set<number>>([
			["error", new Set([276, 500])],
			["info", new Set([200, 800])],
		]);
		expect(names(writtenColors(FIXTURE_COLORS, { stops }))).toEqual([
			"--color-paper",
			"--color-ink",
			"--color-error-276",
			"--color-error-500",
			"--color-info-200",
			"--color-info-800",
		]);
	});

	it("writes the variables each shape of the matrix promises", () => {
		const names = Object.keys(SHAPE_COLORS);
		const written = colorDeclarations(
			SHAPE_COLORS,
			DEFAULT_DARK_CONFIG,
			new Set([...names, ...names.map((name) => `${name}-500`)]),
		)
			.map(([name]) => name)
			.slice(2);
		const promised = SHAPE_MATRIX.flatMap(([name, { shape }]) =>
			shape === "stops" ? [`--color-${name}-500`] : shape === "single" ? [`--color-${name}`] : [],
		);
		expect(written).toEqual(promised);
	});

	it("writes a stop or a pole once, by the entry of its whole name where one shadows it", () => {
		const written = writtenColors(
			{ brand: VIVID, "brand-500": { type: "explicit", value: "#123" }, paper: NEUTRAL },
			{
				stops: new Map([
					["brand", new Set([400, 500])],
					["paper", new Set([500])],
				]),
			},
		);
		expect(names(written)).toEqual([
			// `paper` is a ramp, so it shadows no pole: the pole and its stops are both written.
			"--color-paper",
			"--color-ink",
			"--color-brand-400",
			"--color-brand-500",
			"--color-paper-500",
		]);
		const shadowed = writtenColors(
			{ brand: VIVID, "brand-500": { type: "explicit", value: "#123" } },
			{ stops: new Map([["brand", new Set([500])]]) },
		);
		expect(shadowed.filter(([name]) => name === "--color-brand-500")).toEqual([
			["--color-brand-500", "#123"],
		]);
	});
});

describe("an alias", () => {
	it("is a var() of a pair or an explicit colour", () => {
		const vars = writtenColors({
			"ri-blue": { type: "pair", light: "oklch(0.59 0.08 250)", dark: "oklch(0.69 0.07 246)" },
			"code-keyword": { type: "alias", source: "ri-blue" },
			accent: { type: "explicit", value: "oklch(0.7 0.2 300)" },
			highlight: { type: "alias", source: "accent" },
		});
		expect(vars).toContainEqual(["--color-code-keyword", "var(--color-ri-blue)"]);
		expect(vars).toContainEqual(["--color-highlight", "var(--color-accent)"]);
	});

	it("inlines a keyword it points at, rather than referencing it", () => {
		// A keyword writes no variable of its own — every use is inlined — so a
		// `var(--color-clear)` resolved to nothing and made `bg-overlay` render
		// nothing at all.
		const vars = writtenColors({
			clear: { type: "keyword", value: "transparent" },
			overlay: { type: "alias", source: "clear" },
		});
		expect(vars.slice(2)).toEqual([["--color-overlay", "transparent"]]);
	});

	it("is a var() of each stop it is read at, onto a ramp", () => {
		const written = writtenColors(
			{ brand: VIVID, accent: { type: "alias", source: "brand" } },
			{
				stops: new Map([
					["brand", new Set([500])],
					["accent", new Set([500, 700])],
				]),
			},
		);
		expect(written.slice(2)).toEqual([
			["--color-brand-500", expect.stringMatching(/^light-dark\(/)],
			["--color-accent-500", "var(--color-brand-500)"],
			["--color-accent-700", "var(--color-brand-700)"],
		]);
	});

	it("onto a special colour writes a variable that resolves", () => {
		// The special names always work (theming.md): an alias to one resolves,
		// writes its own variable, and reads as no undefined target.
		const theme = themeOf(
			"@color { surface: paper; line: white; fg: ink; dim: black; tint: current; chain: surface; }",
		);
		expect(writtenColors(theme.colors, { darkConfig: theme.darkConfig })).toEqual(
			expect.arrayContaining([
				["--color-surface", "var(--color-paper)"],
				["--color-line", "oklch(1 0 0)"],
				["--color-fg", "var(--color-ink)"],
				["--color-dim", "oklch(0 0 0)"],
				["--color-tint", "currentColor"],
				["--color-chain", "var(--color-surface)"],
			]),
		);
	});

	it("onto a name that is neither a colour nor a special one is RI-1105", () => {
		expect(readTheme("@color { surface: nope; }").codes).toEqual(["RI-1105"]);
	});
});

describe("generateThemeOverrides", () => {
	it("emits a [data-theme] block for each colour that asks for one, and none for the rest", () => {
		const colors = {
			theme: NEUTRAL,
			brand: { ...VIVID, themeable: true },
			error: FIXTURE_COLORS.error,
		};
		const blocks = generateThemeOverrides(colors, new Set(["theme-700", "theme-500", "brand"]));
		expect(blocks).toEqual([
			'[data-theme="brand"] {\n  --color-theme-500: var(--color-brand-500);\n  --color-theme-700: var(--color-brand-700);\n}',
		]);
	});

	it("writes the name as it stands, because @color refuses one that could leave the selector", () => {
		expect(readTheme("@color { \\22 x: 0.18 330; }").codes).toContain("RI-1035");
	});

	it("emits nothing when no colour asks for one", () => {
		expect(generateThemeOverrides(DEFAULT_COLORS, new Set(["theme-500"]))).toEqual([]);
	});

	it("emits nothing when there is no theme colour to re-point", () => {
		expect(
			generateThemeOverrides({ brand: { ...VIVID, themeable: true } }, new Set(["theme-500"])),
		).toEqual([]);
	});
});
