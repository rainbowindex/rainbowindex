/**
 * The config files suites write beside a project's stylesheets: tsconfig.json
 * `paths` and rainbowindex.json, as text a test hands `write`, `testProject`
 * or `memoryTree`.
 *
 * The alias almost every project declares, `@/*` to `./src/*`, was spelled
 * whole at each site, as a literal or as an object; here it has one name, and
 * a config of another shape is built from the same few parts. The stylesheets
 * themselves are fixture-css.ts's.
 */

/** `value` as a config file holds it: JSON, two-space indented. */
export const json = (value: unknown): string => JSON.stringify(value, null, 2);

/** A tsconfig.json whose `compilerOptions` hold `paths` alone. */
export const tsconfigPaths = (paths: Readonly<Record<string, readonly string[]>>): string =>
	json({ compilerOptions: { paths } });

/** The alias Next.js, create-vite with shadcn, SvelteKit and Nuxt declare: `@/*` to `./src/*`. */
export const TSCONFIG_SRC_PATHS: string = tsconfigPaths({ "@/*": ["./src/*"] });

/** A rainbowindex.json that names `css` the entry. */
export const namedEntry = (css: string): string => json({ css });
