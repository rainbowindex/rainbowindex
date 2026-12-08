/** `rainbowindex preload-fonts`: the preload tags of the client theme's fonts, to stdout. */

import { getFontPreloadLinks, preloadLinkTag } from "../fonts/preload.js";
import type { CliContext } from "./context.js";
import { loadProjectAnalysis } from "./theme-read.js";

/** `rainbowindex preload-fonts`'s options. */
export interface PreloadFontsOptions {
	cssFile?: string;
}

/**
 * The `<link rel="preload">` tags of the theme a client bundle publishes
 * (compile/client-theme.ts) — the faces the Vite plugin preloads for a page,
 * for a host that writes its own `<head>`.
 */
export async function preloadFonts(opts: PreloadFontsOptions, context: CliContext): Promise<void> {
	const { theme } = loadProjectAnalysis(opts, context).analysis;

	const links = getFontPreloadLinks(theme.fonts);
	if (links.length === 0) {
		// Not stdout, which is what `preload-fonts > preload.html` redirects.
		context.out.problem("No font preload links to generate.");
		return;
	}

	for (const link of links) context.out.line(preloadLinkTag(link));
}
