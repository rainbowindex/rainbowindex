/**
 * A font file's format, by its URL: what a file face's `format()` hint says
 * (fonts/emit.ts) and what its preload link's `type` is (fonts/preload.ts).
 * Pure: strings in, strings out.
 */

import { asciiLowercase } from "../chars.js";

/** The formats a font file's `format()` and its preload `type` name. */
export type FontFormat = "woff2" | "woff" | "truetype" | "opentype";

/**
 * The format a font file's URL names, by its extension in any case, past a query
 * or a fragment. `woff2` for an extension this does not know.
 */
export function inferFontFormat(url: string): FontFormat {
	const path = asciiLowercase(url.replace(/[?#].*$/, ""));
	if (path.endsWith(".woff")) return "woff";
	if (path.endsWith(".ttf")) return "truetype";
	if (path.endsWith(".otf")) return "opentype";
	return "woff2";
}
