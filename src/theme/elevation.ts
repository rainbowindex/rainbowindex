/**
 * The elevation shadows every theme ships with ({@link DEFAULT_SHADOWS}): a
 * named scale with values, which `@shadow` merges onto as it does onto
 * anything an earlier block set.
 *
 * Light and dark draw elevation differently. Light mode lays a hairline
 * outside the box and stacks soft drops under it. Dark mode lights the box from
 * inside, with a top highlight and an inner ring, over darker drops. Each step
 * carries every layer either mode draws, and a layer one mode doesn't draw is
 * transparent in it, so a step is one value that follows `color-scheme` as a
 * colour pair does, with no second block and no `.dark` override. The neutral
 * theme's shadows are built the same way (styles/themes/neutral.css).
 *
 * docs/theming.md lists every layer's geometry and colour in a table, and
 * quotes what `shadow-px` compiles to: change a value here and change both.
 */
import { lightDark } from "./color/declarations.js";
import type { ThemeScales } from "./resolved-theme.js";

// A layer's colour in each mode is a `light-dark()` pair. A transparent side
// keeps the hue of the side that draws: white for the dark mode's light layers,
// black for the light mode's. A `/alpha` modifier replaces every layer's alpha,
// so a hidden layer it brings back is then white on a light surface or black on
// a dark one.

/** The light mode's ink: the hairline and every drop. */
const LIGHT_INK = "oklch(0 0 0 / 0.06)";
/** The dark mode's drop: darker than the light one, to read on a dark surface. */
const DARK_DROP = "oklch(0 0 0 / 0.3)";
/** The dark mode's inner ring. */
const DARK_EDGE = "oklch(1 0 0 / 0.06)";
/** The dark mode's top highlight. */
const DARK_HIGHLIGHT = "oklch(1 0 0 / 0.08)";

/** Dark mode: a 1px highlight along the inside of the top edge. */
const HIGHLIGHT = `inset 0 1px 0 0 ${lightDark("oklch(1 0 0 / 0)", DARK_HIGHLIGHT)}`;
/** Dark mode: a 1px ring inside the box. */
const INNER_RING = `inset 0 0 0 1px ${lightDark("oklch(1 0 0 / 0)", DARK_EDGE)}`;
/** Light mode: a 1px hairline outside the box. */
const OUTER_RING = `0 0 0 1px ${lightDark(LIGHT_INK, "oklch(0 0 0 / 0)")}`;
/** Both modes: a 1px ring inside the box, which the `-inset` steps draw in place of the two above. */
const INSET_EDGE = `inset 0 0 0 1px ${lightDark(LIGHT_INK, DARK_EDGE)}`;

/**
 * The drops' vertical offsets, nearest first: step `n` stacks the first `n`.
 * Each drop blurs as far as it falls and pulls in by half that, so a step's
 * shadow grows from under the box rather than spreading around it.
 */
const DROP_OFFSETS = [1, 3, 6, 12, 24, 48, 96] as const;

/** The first `count` drops, nearest first. */
function drops(count: number): string[] {
	const color = lightDark(LIGHT_INK, DARK_DROP);
	return DROP_OFFSETS.slice(0, count).map((y) => `0 ${y}px ${y}px -${y / 2}px ${color}`);
}

/**
 * The shadow scale a theme ships with.
 *
 * - `px` is the 1px edge alone, with no lift.
 * - `1` to `7` add one drop each, so a step's number is how many drops it stacks.
 * - `1-inset` and `2-inset` are `1` and `2` with the light mode's hairline drawn
 *   inside the box, for a box whose edge has to stay within its own bounds.
 *
 * `@shadow` merges onto these, so a block that names one replaces it, and
 * `key: initial;` removes one. Frozen: every theme copies it, and nothing two
 * themes share can be changed through either.
 */
export const DEFAULT_SHADOWS: Readonly<ThemeScales["shadows"]> = Object.freeze({
	px: [HIGHLIGHT, INNER_RING, OUTER_RING].join(", "),
	...Object.fromEntries(
		DROP_OFFSETS.map((_, index) => [
			String(index + 1),
			[HIGHLIGHT, INNER_RING, OUTER_RING, ...drops(index + 1)].join(", "),
		]),
	),
	"1-inset": [HIGHLIGHT, INSET_EDGE, ...drops(1)].join(", "),
	"2-inset": [HIGHLIGHT, INSET_EDGE, ...drops(2)].join(", "),
});
