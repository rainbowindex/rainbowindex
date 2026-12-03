/**
 * Oxlint plugin for Rainbow Index projects.
 *
 * Oxlint loads a JS plugin by module specifier and reads its default export,
 * so this entry keeps a default export even though the rest of the package
 * prefers named ones. Register it from a Vite+ `vite.config.ts`:
 *
 * ```ts
 * export default defineConfig({
 * 	lint: {
 * 		jsPlugins: [{ name: "rainbowindex", specifier: "rainbowindex/oxlint" }],
 * 		rules: {
 * 			"rainbowindex/prefer-ri": "error",
 * 			"rainbowindex/no-unknown-class": "error",
 * 			"rainbowindex/no-conflicting-classes": "warn",
 * 		},
 * 	},
 * });
 * ```
 *
 * The plugin is the ESLint entry's own object (`lint/index.ts`), re-exported:
 * a rule that says what a class *means* has to answer the same way in both
 * linters — it reads the project's compiled theme through the editor API, and
 * there is one right answer — and `prefer-ri`, which reads one import
 * statement, is the same rule in both for the same reason.
 *
 * Nothing is imported from `@oxlint/plugins`: that package is a transitive
 * dependency of Oxlint that a consumer cannot resolve, and its `definePlugin` /
 * `defineRule` helpers are identity functions with no runtime behavior to reuse.
 * The rule shape both hosts read is `LintRule`, declared beside the rules.
 */

export * from "./lint/index.js";
export { default } from "./lint/index.js";
