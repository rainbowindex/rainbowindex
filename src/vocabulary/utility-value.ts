/**
 * How a functional `@utility` body reads its class's suffix: `var(--value)`,
 * and the two Tailwind calls a body may still hold in its place — the spelling
 * the directive reader warns about (RI-1051, directives/utility.ts), the
 * migrator rewrites (migrate/utility.ts) and the resolver substitutes
 * (utilities/custom.ts).
 */

/**
 * What a functional `@utility` body reads the class suffix as: the resolver
 * writes the suffix wherever a body reads it (utilities/custom.ts), and the
 * Tailwind migrator writes it in place of `--value(…)` (migrate/utility.ts).
 */
export const VALUE_PLACEHOLDER = "var(--value)";

/** Tailwind's two calls for reading a class suffix, which are neither CSS nor {@link VALUE_PLACEHOLDER}. */
export const TAILWIND_VALUE = "--value";
export const TAILWIND_MODIFIER = "--modifier";
export const TAILWIND_VALUE_CALLS: readonly string[] = [TAILWIND_VALUE, TAILWIND_MODIFIER];
