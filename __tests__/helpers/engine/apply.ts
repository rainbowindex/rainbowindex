/**
 * The PostCSS `@apply` pass on its own. What it leaves is read back as every
 * compiled stylesheet is (compiled-css.ts).
 *
 * `processApply` (integrations/postcss/apply.ts) is what the plugin runs over a
 * parsed stylesheet once the theme is resolved. A suite that is about the pass —
 * its caches, the order it emits in, where a nested block lands — runs it here
 * against a theme it chose, without a project or the rest of the plugin.
 */

import type { Root } from "postcss";
import { type ApplyOptions, processApply } from "../../../src/integrations/postcss/apply.js";
import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { type CSSInput, readCSS } from "./compiled-css.js";
import { hearing, type Said } from "../kit/diagnostics.js";
import { shippedDefaults } from "./theme.js";

/** What one pass left: the stylesheet, its text, and what the pass reported, in order, with no dedupe. */
export interface Applied extends Said {
	readonly root: Root;
	readonly css: string;
}

/** Run the `@apply` pass over `css` (text, or a root a test built) against `theme`. */
export function applyTo(
	css: CSSInput,
	theme: ResolvedTheme = shippedDefaults(),
	options: Partial<ApplyOptions> = {},
): Applied {
	const root = readCSS(css);
	const { found, warnings, codes } = hearing((report) =>
		processApply(root, theme, report, { cssPath: undefined, ...options }),
	);
	return { root, css: root.toString(), found, warnings, codes };
}
