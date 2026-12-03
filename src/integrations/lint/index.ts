/**
 * The theme-aware lint rules, in the shape ESLint reads.
 *
 * `rainbowindex/eslint` is a flat-config plugin object:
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
 * The rules, and the plugin object itself, are shared with
 * `rainbowindex/oxlint`, which re-exports this whole entry. Both find the
 * project's CSS entry on their own — pass `{ css: "styles/app.css" }` as the
 * rule's option when it lives somewhere the candidate list does not look.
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
