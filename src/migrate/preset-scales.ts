/**
 * What a migrated entry holds before its own directives, by directive: what
 * `rainbowindex/tailwind.css` ships ({@link PRESET_SCALES}), and what Rainbow
 * Index ships with or without it ({@link SHIPPED_SCALES}).
 *
 * `--color-*: initial` in a Tailwind `@theme` means "this scale is empty except
 * for what I declare". A migrated entry imports the preset, which is Tailwind's
 * own default scales — so the clear survives the translation only if the preset
 * is cleared with it, which is spelled `token: initial`, once per token. Hence
 * these lists: the migrator has to know the names to remove them.
 *
 * It cannot read the preset. `migrate/tailwind.ts` is text in, text out, with no
 * `node:` in its graph so a browser can run it, so the names are generated
 * beside it instead: `scripts/generate-preset.mjs` writes
 * `preset-scales.generated.ts` in the same run, from the same read of Tailwind's
 * theme.css, as the preset. A directive missing from {@link PRESET_SCALES} is
 * one the preset ships nothing in (`@z`, `@opacity`, `@duration`, `@font`,
 * `@spacing`). `DEFAULT` is Tailwind's bare `--radius` / `--shadow` / `--blur`,
 * which its namespace clear takes with the rest.
 *
 * The preset also defines the shadow families (shadows.ts) as `@utility` blocks,
 * which no removal reaches, so a clear of one is reported instead of silently
 * undone. {@link BUILT_IN_CLEARS} is written by hand, as no generator can read
 * what it says.
 */

import { shippedScaleTokens } from "../directives/scales.js";
import { wordList } from "../text.js";
import { PRESET_TOKENS } from "./preset-scales.generated.js";
import type { ManualStepKind } from "./steps.js";

/** Directive → the tokens the preset defines in it, in the preset's own order. */
const PRESET_SCALES: ReadonlyMap<string, readonly string[]> = new Map(
	Object.entries(PRESET_TOKENS).map(([directive, names]) => [directive, wordList(names)]),
);

/**
 * Directive → the tokens Rainbow Index ships in it itself, with or without the
 * preset: each scale a theme with no directives already holds a token of
 * (theme/defaults.ts), read from that theme rather than listed here, so a token
 * added there is removed from the day it ships. A directive whose scale starts
 * empty is not here.
 *
 * A Tailwind clear of the namespace means "nothing here but what I declare",
 * and these are as much in the way of that as the preset's tokens, so a
 * `--<namespace>-*: initial` removes them along with the preset's, and
 * `--*: initial` removes them on its own: deleting the preset import, which that
 * clear is reported as, leaves them standing. Unlike {@link BUILT_IN_CLEARS},
 * each is a scale token, and `token: initial` takes it out.
 */
export const SHIPPED_SCALES: ReadonlyMap<string, readonly string[]> = new Map(
	// The colour and spacing scales ship a token each too (the `theme` colour, the
	// spacing `base`), but neither is a scale token a Tailwind clear names: a
	// `--color-*: initial` clears the preset's palette, not the base RI builds
	// every colour on, and `--spacing-*` no token at all.
	[...shippedScaleTokens()].filter(
		([directive]) => directive !== "color" && directive !== "spacing",
	),
);

/**
 * What a clear of `directive`'s namespace has to remove: the tokens the preset
 * ships in it, and those Rainbow Index ships there itself. Both are empty for a
 * namespace with no directive here, or one nothing ships in.
 */
export function tokensAClearRemoves(directive: string | null): {
	readonly preset: readonly string[];
	readonly shipped: readonly string[];
} {
	if (directive === null) return { preset: [], shipped: [] };
	return {
		preset: PRESET_SCALES.get(directive) ?? [],
		shipped: SHIPPED_SCALES.get(directive) ?? [],
	};
}

/**
 * Clears no removal here expresses, because what they clear is built into the
 * compiler rather than shipped by the preset.
 *
 * A removal takes a token out of a scale. These ask for something else:
 *
 * - `white` and `black` are colour keywords the resolver always knows rather
 *   than `@color` entries, so `white: initial` removes nothing and warns
 *   `[RI-1103]` in the build it produced.
 * - An undeclared `@font` slot falls back to the system stack for `sans`,
 *   `serif` and `mono`, so `sans: initial` changes nothing a class can see.
 * - `@spacing` carries one built-in base step, and `base: initial` is not a
 *   length.
 * - The container ladder is built in and has no theme namespace at all.
 *
 * Tailwind emits nothing for the utilities each of these covers, so writing the
 * removal anyway, or writing nothing, undoes the clear in silence. Each is
 * reported instead, as the step of its kind (steps.ts), keyed by the exact
 * `@theme` key whose `initial` reaches it: the wildcard, and the per-token
 * spelling where Tailwind has one.
 */
export const BUILT_IN_CLEARS: ReadonlyMap<string, ManualStepKind> = new Map([
	["--color-*", "clear/built-in/color"],
	["--color-white", "clear/built-in/color"],
	["--color-black", "clear/built-in/color"],
	["--font-*", "clear/built-in/font"],
	["--font-sans", "clear/built-in/font"],
	["--font-serif", "clear/built-in/font"],
	["--font-mono", "clear/built-in/font"],
	["--spacing", "clear/built-in/spacing"],
	["--spacing-*", "clear/built-in/spacing"],
	["--container-*", "clear/built-in/container"],
]);
