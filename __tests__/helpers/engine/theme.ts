/**
 * A theme from CSS, read the way the compiler reads one.
 *
 * `analyzeProjectCSS` is the reading every surface shares: it extracts the
 * directives, resolves them and parses the `ri-disable` pragmas, and puts every
 * warning of all three on one list. Building a theme any other way — resolving
 * hand-written directive records, or extracting with a throwaway warning array —
 * skips a step a user's stylesheet never skips, and drops the warnings the
 * skipped step would have raised.
 */

import { analyzeProjectCSS, type ProjectAnalysis } from "../../../src/compile/analyze.js";
import type { RiCode } from "../../../src/diagnostics.js";
import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { type Heard, heard, quiet } from "../kit/diagnostics.js";
import { FIXTURE_LAYERS, type FixtureLayer } from "../fixtures/fixture-layers.js";
import { lazy } from "../../../src/memo.js";

/** A stylesheet's analysis, and what it reported: each warning's message, and its code. */
export interface ThemeRead extends ProjectAnalysis, Heard {}

/** Everything reading `css` produced: the theme, its directives, every warning and its code. */
export function readTheme(css: string): ThemeRead {
	const analysis = analyzeProjectCSS(css);
	return { ...analysis, ...heard(analysis) };
}

/** What {@link themeOf} lets a stylesheet say. */
export interface ThemeOfOptions {
	/**
	 * The codes the fixture raises on purpose, any number of times — RI-1032
	 * for a sheet that shadows a built-in by design. Any other warning still
	 * throws.
	 */
	readonly expecting?: readonly RiCode[];
}

/**
 * The theme `css` declares, for a test that needs a theme and not its warnings.
 * A stylesheet that warns throws instead: the warning is either the test's
 * subject, which {@link readTheme} returns, or a mistake in the fixture. A
 * fixture whose one warning is its point names that code in `expecting`.
 */
export function themeOf(css = "", { expecting = [] }: ThemeOfOptions = {}): ResolvedTheme {
	const read = readTheme(css);
	const unexpected = read.sink.diagnostics.filter(({ code }) => !expecting.includes(code));
	return quiet("themeOf()", "readTheme()", heard(unexpected), read.theme);
}

/**
 * The theme a stylesheet with no directives has: the shipped defaults, and
 * nothing else. One object, built on first use, so the caches the compiler
 * keys by theme hold one entry for it however many tests ask — and shared, so
 * a test changes a copy of it, never the object. The engine's own
 * `defaultTheme()` (src/theme/defaults.ts) builds a fresh one per call.
 */
export const shippedDefaults: () => ResolvedTheme = lazy(() => themeOf());

/**
 * A theme as a helper takes one: the resolved theme itself, or the CSS that
 * declares it, `""` being the shipped defaults. {@link asTheme} reads it.
 */
export type ThemeSource = ResolvedTheme | string;

/**
 * The theme `source` stands for: a resolved theme is itself, `""` is
 * {@link shippedDefaults} (the one object, so a compiler cache keyed by theme
 * keeps one entry for it), and any other CSS is the theme it declares, read by
 * {@link themeOf}, so CSS that warns throws.
 */
export function asTheme(source: ThemeSource = ""): ResolvedTheme {
	if (typeof source !== "string") return source;
	return source === "" ? shippedDefaults() : themeOf(source);
}

export type { FixtureLayer } from "../fixtures/fixture-layers.js";

/**
 * `base` with the fixture `layers` (fixture-layers.ts) under it. Each layer
 * fills theme keys no other layer touches, and a value `base` defines wins
 * over the fixture's, so the result is the same whatever order the layers are
 * named in:
 *
 *     withFixtures(["scales", "typography"]);
 *     withFixtures(["scales"], themeOf("@animate { wiggle: … }"));
 */
export function withFixtures(
	layers: readonly FixtureLayer[],
	base: ResolvedTheme = shippedDefaults(),
): ResolvedTheme {
	const theme: Record<string, unknown> = { ...base };
	for (const layer of layers) {
		for (const [key, table] of Object.entries(FIXTURE_LAYERS[layer])) {
			theme[key] = { ...table, ...(base[key as keyof ResolvedTheme] as object) };
		}
	}
	return theme as unknown as ResolvedTheme;
}
