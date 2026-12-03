/**
 * The `<link rel="preload">` tags a page gets for the font faces its entry
 * marks `preload`, so the browser fetches a font alongside the stylesheet
 * rather than after it.
 */

import { existsSync } from "node:fs";
import { join, posix } from "node:path";
import type { HtmlTagDescriptor } from "vite";
import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import type { FontPreloadLink } from "../../fonts/preload.js";
import type { Report } from "../../report.js";

/** Where Vite serves `public/`, and the directory itself. */
export interface PublicFiles {
	readonly base: string;
	readonly publicDir: string;
}

/** Where the tags are made: the files Vite serves, and the faces it has said no tag for, on the Report it said so on. */
export interface PreloadContext extends PublicFiles {
	/** Faces already reported with RI-1222; the HTML hook runs on every dev page load. */
	readonly unpreloadable: Set<string>;
	/** Where the plugin says what it finds: Vite's logger (vite/state.ts). */
	readonly report: Report;
}

/**
 * A preload tag per face, for the page at `htmlPath`. A face whose URL Vite
 * rewrites can have no link that names what the page loads: RI-1222, once per
 * face, unless the `ri-disable` comments `sink` holds silence it.
 */
export function fontPreloadTags(
	links: readonly FontPreloadLink[],
	context: PreloadContext,
	htmlPath: string,
	sink: { silences(found: Diagnostic): boolean },
): HtmlTagDescriptor[] {
	const tags: HtmlTagDescriptor[] = [];
	for (const link of links) {
		const href = preloadHref(link.href, context, htmlPath);
		if (href === null) {
			const found = unpreloadableFace(link.href);
			if (!context.unpreloadable.has(link.href) && !sink.silences(found)) {
				context.unpreloadable.add(link.href);
				context.report.report(found);
			}
			continue;
		}
		tags.push({
			tag: "link",
			attrs: { rel: "preload", href, as: link.as, type: link.type, crossorigin: true },
			injectTo: "head",
		});
	}
	return tags;
}

/** RI-1222 for a face {@link fontPreloadTags} could give no link. */
function unpreloadableFace(href: string): Diagnostic {
	return diagnostic(
		"RI-1222",
		`@font face "${href}" is marked preload, but it's neither a file in Vite's public directory nor an absolute URL, so Vite serves it from a URL the plugin can't know. No preload link was added. Move the file into public/ and write url("/<path>"), or use an absolute URL.`,
	);
}

/**
 * The URL a page has to preload to hit the file its stylesheet loads, or
 * null when Vite moves that file.
 *
 * An absolute URL is final. A `/` path to a file in `public/` is served under
 * `base` — relative to the page when `base` is, the way Vite writes its own
 * tags. Anything else Vite rewrites: a relative path is bundled under a
 * hashed name, and so is a `/` path it resolves from the root, so a link to
 * the URL as written would fetch a second copy, or nothing.
 */
function preloadHref(
	href: string,
	{ base, publicDir }: PublicFiles,
	htmlPath: string,
): string | null {
	if (/^(?:https?:)?\/\//i.test(href)) return href;
	if (!href.startsWith("/") || publicDir === "") return null;
	if (!existsSync(join(publicDir, href.replace(/[?#].*$/, "")))) return null;
	if (base.startsWith(".")) return posix.relative(posix.dirname(htmlPath), href);
	return base + href.slice(1);
}
