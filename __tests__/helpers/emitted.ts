/**
 * What the utility families write, spelled once for the suites that expect it.
 *
 * A family's output has shapes several suites assert: the box-shadow chain
 * every layer composes, the filter chains, the colour mix an alpha writes, the
 * fluid ramp, the selector a between-children rule nests under. Each suite
 * declared its own copy under a comment explaining the mechanism again, two of
 * them with different signatures for one mix, so a change to one shape was an
 * edit to every copy and a missed one a confusing diff in an unrelated suite.
 *
 * These are expected values written by hand, not imports from `src/`: a
 * golden spelling the families are held to, not the families' own answer.
 */

/**
 * The `box-shadow` every shadow and ring class composes: each layer's slot,
 * read with the transparent fallback, so a class sets its own layer and leaves
 * the rest.
 */
export const BOX_SHADOW =
	"var(--ri-inset-shadow, 0 0 #0000), var(--ri-inset-ring-shadow, 0 0 #0000), var(--ri-ring-offset-shadow, 0 0 #0000), var(--ri-ring-shadow, 0 0 #0000), var(--ri-shadow, 0 0 #0000)";

/**
 * The `filter` chain: every member's slot, empty when unset, so a member left
 * unset contributes no function and a chain with every slot unset is `none`.
 */
export const FILTER_CHAIN =
	"var(--ri-blur,) var(--ri-brightness,) var(--ri-contrast,) var(--ri-grayscale,) var(--ri-hue-rotate,) var(--ri-invert,) var(--ri-saturate,) var(--ri-sepia,) var(--ri-drop-shadow,)";

/** The `backdrop-filter` chain, read as {@link FILTER_CHAIN} is. */
export const BACKDROP_CHAIN =
	"var(--ri-backdrop-blur,) var(--ri-backdrop-brightness,) var(--ri-backdrop-contrast,) var(--ri-backdrop-grayscale,) var(--ri-backdrop-hue-rotate,) var(--ri-backdrop-invert,) var(--ri-backdrop-saturate,) var(--ri-backdrop-sepia,) var(--ri-backdrop-opacity,)";

/** `color` at `alpha`, as an alpha modifier writes it: mixed with transparent in OKLab. */
export const colorMix = (color: string, alpha: string): string =>
	`color-mix(in oklab, ${color} ${alpha}, transparent)`;

/**
 * What a shadow-family colour class writes: the colour multiplied by the
 * family's alpha slot, which is where a size class's `/alpha` lands.
 */
export const shadowColor = (color: string, slot = "--ri-shadow-alpha"): string =>
	colorMix(color, `var(${slot}, 100%)`);

/** `n` spacing steps. */
export const spacing = (n: string): string => `calc(${n} * var(--spacing))`;

/** A radius of `n` spacing steps, scaled by the corner shape's slot. */
export const radius = (n: string): string =>
	`calc(${n} * var(--spacing) * var(--ri-rounded-scale, 1))`;

/** What a between-children rule (`divide-*`, `space-*`) nests under: every child but the last. */
export const BETWEEN_CHILDREN = ":where(& > :not(:last-child))";

/**
 * The interpolation a fluid ramp writes for `family`: from `start`, growing by
 * `slope` across the range its variables name, the scope's first, then the
 * family's, then the theme's.
 */
export function fluidRamp(
	family: "text" | "spacing",
	unit: "vi" | "vw",
	start: string,
	slope: string,
): string {
	const min = `var(--fluid-scope-min, var(--fluid-${family}-min, var(--fluid-min)))`;
	const max = `var(--fluid-scope-max, var(--fluid-${family}-max, var(--fluid-max)))`;
	return `calc(${start} + ${slope} * ((100${unit} - ${min}) / calc(${max} - ${min})))`;
}
