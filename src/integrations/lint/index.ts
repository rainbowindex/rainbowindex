/**
 * The theme-aware lint rules, as one plugin object in the shape both ESLint and
 * Oxlint read: `rainbowindex/eslint` and `rainbowindex/oxlint` are this module.
 *
 * ESLint reads it as a flat-config plugin:
 *
 * ```js
 * // eslint.config.js
 * import rainbowindex from "rainbowindex/eslint";
 *
 * export default [
 * 	{
 * 		files: ["src/**\/*.{js,jsx,ts,tsx}"],
 * 		plugins: { rainbowindex },
 * 		rules: {
 * 			"rainbowindex/prefer-ri": "error",
 * 			"rainbowindex/no-unknown-class": "error",
 * 			"rainbowindex/no-conflicting-classes": "warn",
 * 		},
 * 	},
 * ];
 * ```
 *
 * Oxlint loads a JS plugin by module specifier and reads its default export,
 * so the plugin is the default export even though the rest of the package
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
 * One object for both linters: a rule that says what a class *means* has to
 * answer the same way in both — it reads the project's compiled theme through
 * the editor API, and there is one right answer — and `prefer-ri`, which reads
 * one import statement, is the same rule in both for the same reason. Both find
 * the project's CSS entry on their own; pass `{ css: "styles/app.css" }` as the
 * rule's option when it lives somewhere the candidate list does not look.
 *
 * Nothing is imported from `@oxlint/plugins`: that package is a transitive
 * dependency of Oxlint that a consumer cannot resolve, and its `definePlugin` /
 * `defineRule` helpers are identity functions with no runtime behavior to reuse.
 * The rule shape both hosts read is `LintRule`, declared beside the rules.
 */

export { noConflictingClassesRule, noUnknownClassRule, preferRiRule, rules } from "./rules.js";
export type { ThemeSourceOptions } from "./theme.js";
export type {
	LintContext,
	LintFix,
	LintFixer,
	LintLoc,
	LintReport,
	LintRule,
	LintSourceCode,
	LintSuggestion,
	LintVisitor,
} from "./rules.js";
import { type LintRule, rules } from "./rules.js";

/** A linter plugin, in the shape both Oxlint and ESLint read: a name, and the rules under it. */
export interface LintPlugin {
	meta: { name: string };
	rules: Readonly<Record<string, LintRule>>;
}

/** The plugin object both entries export: `plugins: { rainbowindex }`. */
export const plugin: LintPlugin = {
	meta: { name: "rainbowindex" },
	rules,
};

export default plugin;
