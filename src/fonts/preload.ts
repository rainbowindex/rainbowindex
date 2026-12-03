/**
 * Font preload — the `<link rel="preload">` a page's `<head>` takes for each
 * file face a slot marks `preload`, so the browser fetches the font before the
 * stylesheet asks for it. Read by the Vite plugin (integrations/vite.ts) and
 * the CLI (`preload-fonts`). Pure: strings in, strings out.
 */

import { type FontFormat, inferFontFormat } from "./format.js";
import type { FontSlot } from "./model.js";

/** Format → IANA MIME type, for preload `type` attributes. */
const FONT_FORMAT_MIME = {
	woff2: "font/woff2",
	woff: "font/woff",
	truetype: "font/ttf",
	opentype: "font/otf",
} as const satisfies Record<FontFormat, string>;

/** One font preload: the attributes of its `<link rel="preload">`. */
export interface FontPreloadLink {
	href: string;
	as: "font";
	type: (typeof FONT_FORMAT_MIME)[FontFormat];
	crossorigin: true;
}

/**
 * The preload of each face a local slot (a file or a URL) marks `preload`,
 * each URL once.
 */
export function getFontPreloadLinks(slots: readonly FontSlot[]): FontPreloadLink[] {
	const links: FontPreloadLink[] = [];
	const seen = new Set<string>();
	for (const slot of slots) {
		// Google Fonts returns CSS stylesheets, not font binaries — we can't
		// determine the actual .woff2 URL without fetching the CSS at build time,
		// so preload is only supported for local file / raw URL providers.
		if (slot.kind !== "local") continue;
		for (const face of slot.faces) {
			if (!face.preload) continue;
			const { url } = face.source;
			if (seen.has(url)) continue;
			seen.add(url);
			links.push({
				href: url,
				as: "font",
				type: FONT_FORMAT_MIME[inferFontFormat(url)],
				crossorigin: true,
			});
		}
	}
	return links;
}

/** A preload link as the tag a page's `<head>` holds, its URL escaped for the attribute. */
export function preloadLinkTag(link: FontPreloadLink): string {
	const href = link.href
		.replace(/&/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/'/g, "&#39;");
	return `<link rel="preload" href="${href}" as="${link.as}" type="${link.type}" crossorigin>`;
}
