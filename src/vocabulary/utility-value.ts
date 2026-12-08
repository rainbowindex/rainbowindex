/**
 * How a functional `@utility` body reads its class's suffix: `var(--value)`,
 * and the two Tailwind calls a body may still hold in its place, which the
 * directive reader warns about (RI-1051) and the migrator rewrites.
 */

/**
 * What a functional `@utility` body reads the class suffix as: the suffix is
 * written wherever a body reads it, and the Tailwind migrator writes it in
 * place of `--value(…)`.
 */
export const VALUE_PLACEHOLDER = "var(--value)";

/** Tailwind's two calls for reading a class suffix, which are neither CSS nor {@link VALUE_PLACEHOLDER}. */
export const TAILWIND_VALUE = "--value";
export const TAILWIND_MODIFIER = "--modifier";
export const TAILWIND_VALUE_CALLS: readonly string[] = [TAILWIND_VALUE, TAILWIND_MODIFIER];
