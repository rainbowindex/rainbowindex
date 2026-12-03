/**
 * What `rainbowindex/tailwind.css` ships, by directive.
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
 * theme.css, as the preset. {@link PRESET_BREAKPOINTS} is the breakpoints with
 * their lengths, which is what a variant is compared against.
 * {@link PRESET_SCALES} is every token block, by directive; a directive
 * missing from it is one the preset ships nothing in
 * (`@z`, `@opacity`, `@duration`, `@font`, `@spacing`), so clearing that
 * namespace in Tailwind translates to nothing — there is no default scale for
 * the clear to fight. `DEFAULT` is Tailwind's bare `--radius` / `--shadow` /
 * `--blur`, which its namespace clear takes with the rest.
 *
 * The preset also defines the shadow families (shadows.ts) as `@utility` blocks,
 * which no removal reaches, so a clear of one is reported instead of silently
 * undone. {@link BUILT_IN_CLEARS} is written by hand, as no generator can read
 * what it says.
 */

import { wordList } from "../text.js";
import {
	PRESET_BREAKPOINTS as BREAKPOINT_LENGTHS,
	PRESET_TOKENS,
} from "./preset-scales.generated.js";
import type { ManualStepKind } from "./steps.js";

/** Directive → the tokens the preset defines in it, in the preset's own order. */
export const PRESET_SCALES: ReadonlyMap<string, readonly string[]> = new Map(
	Object.entries(PRESET_TOKENS).map(([directive, names]) => [directive, wordList(names)]),
);

/** Each breakpoint the preset defines → its length, in the preset's own order. */
export const PRESET_BREAKPOINTS: ReadonlyMap<string, string> = new Map(
	Object.entries(BREAKPOINT_LENGTHS),
);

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
