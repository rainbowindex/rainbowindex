/**
 * The names of the theme variables a class reads by name, spelled once: the
 * rows that write them (variables.ts) and the utilities that read them both
 * take them from here, so a class never reads a variable `:root` does not
 * write.
 */

import type { DesignTokenType } from "../scales.js";
import type { ThemeVariable } from "./variables.js";

/** The prefix of a text size's variables: `--text-lg`. */
export const TEXT_PREFIX = "text";

/** What follows a text size's name in its line height's variable: `--text-lg-leading`. */
export const TEXT_LEADING_SUFFIX = "-leading";

/** The prefix of an animation's variable: `--animate-spin`. */
export const ANIMATE_PREFIX = "animate";

/** The spacing base's variable. */
export const SPACING_PROPERTY = "--spacing";

/** A reference to the text size `size`: `var(--text-lg)`. */
export function textVariable(size: string): string {
	return `var(--${TEXT_PREFIX}-${size})`;
}

/** A reference to the line height of the text size `size`: `var(--text-lg-leading)`. */
export function textLeadingVariable(size: string): string {
	return `var(--${TEXT_PREFIX}-${size}${TEXT_LEADING_SUFFIX})`;
}

/** A reference to the animation `name`: `var(--animate-spin)`. */
export function animationVariable(name: string): string {
	return `var(--${ANIMATE_PREFIX}-${name})`;
}

/** `steps` spacing steps: `calc(4 * var(--spacing))`. */
export function spacingSteps(steps: string | number): string {
	return `calc(${steps} * var(${SPACING_PROPERTY}))`;
}

/**
 * `--<prefix>-<token><suffix>`, filed in the token tree under `token` and the
 * suffix, unless `path` files it elsewhere: a ramp's stop under its ramp.
 */
export function variableOf<Value extends string | null>(
	prefix: string,
	token: string,
	value: Value,
	type: DesignTokenType | null,
	{ suffix = "", path }: { readonly suffix?: string; readonly path?: readonly string[] } = {},
): ThemeVariable<Value> {
	return {
		token,
		name: `--${prefix}-${token}${suffix}`,
		value,
		path: path ?? [`${token}${suffix}`],
		type,
	};
}
