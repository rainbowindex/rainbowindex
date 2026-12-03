/**
 * The PostCSS `@apply` pass on its own. What it leaves is read back as every
 * compiled stylesheet is (compiled-css.ts).
 *
 * `processApply` (integrations/postcss/apply.ts) is what the plugin runs over a
 * parsed stylesheet once the theme is resolved. A suite that is about the pass —
 * its caches, the order it emits in, where a nested block lands — runs it here
 * against a theme it chose, without a project or the rest of the plugin.
 */

import postcss, { type Root } from "postcss";
import { type ApplyOptions, processApply } from "../../src/integrations/postcss/apply.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { type Heard, heard } from "./diagnostics.js";
import { defaultTheme } from "./theme.js";
import { collect } from "../../src/report.js";

/** What one pass left: the stylesheet, its text, and what the pass reported, in order, with no dedupe. */
export interface Applied extends Heard {
	readonly root: Root;
	readonly css: string;
}

/** Run the `@apply` pass over `css` (text, or a root a test built) against `theme`. */
export function applyTo(
	css: string | Root,
	theme: ResolvedTheme = defaultTheme(),
	options: Partial<ApplyOptions> = {},
): Applied {
	const root = typeof css === "string" ? postcss.parse(css) : css;
	const warnings = collect();
	processApply(root, theme, warnings, { cssPath: undefined, ...options });
	return { root, css: root.toString(), ...heard(warnings) };
}
