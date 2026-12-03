/**
 * What a font slot loads, as data: each `@font-face` it writes as the list of
 * its descriptors, and each stylesheet it imports as its URL. fonts/emit.ts
 * prints both into the stylesheet, beside the `--font-<slot>` stack that names
 * the families these load.
 *
 * Bundled with fonts/emit.ts into `rainbowindex/editor`, so nothing here may
 * import `node:`, directly or through the Google client (fonts/google/).
 */

import { escapeCSSString } from "../css/escape.js";
import type { TokenDeclaration } from "../css/print.js";
import { inferFontFormat } from "./format.js";
import { slotMetrics } from "./metrics.js";
import {
	asksForItalics,
	type FileFace,
	type FontMetrics,
	type FontSlot,
	faceStyle,
	faceStyleText,
	faceWeight,
	type GoogleFace,
} from "./model.js";

/**
 * One `@font-face`, as its descriptors in the order the rule writes them: each
 * a name and the CSS value it holds, a string quoted and escaped.
 */
export type FontFaceDescriptors = readonly TokenDeclaration[];

/** What a slot writes to load its font. */
export interface SlotFaces {
	/**
	 * The stylesheets the slot imports, by URL: a Google face's, whose CDN
	 * serves CSS that holds the real `@font-face` rules rather than font files.
	 */
	readonly imports: readonly string[];
	/** The slot's `@font-face` rules: the metrics-matched fallback first, then one per file face. */
	readonly fontFaces: readonly FontFaceDescriptors[];
	/**
	 * The family of the metrics-matched fallback face, which the slot's stack
	 * names after its own; null when the slot writes none.
	 */
	readonly fallbackFamily: string | null;
}

/** A slot that loads nothing: a system stack, a manual stack, or a reference. */
const LOADS_NOTHING: SlotFaces = Object.freeze({
	imports: [],
	fontFaces: [],
	fallbackFamily: null,
});

/**
 * The Google Fonts CSS API v2 URL of a family's face.
 *
 * The `wght` axis takes the face's weight as it was read (`FaceWeight.spans`):
 * each span a value, `100..900` for a range and `400` for one weight, a list
 * joined with `;`. The `@font` parser refuses a weight on a Google face that
 * names no span, so every face here has one.
 *
 * **CSP note:** this is an external URL (fonts.googleapis.com). A project with
 * a strict Content-Security-Policy must allow `fonts.googleapis.com` in
 * `style-src` and `fonts.gstatic.com` in `font-src`, or load the family from a
 * local file instead of `from: google`.
 */
function googleFontsUrl(family: string, face: GoogleFace): string {
	const encodedFamily = encodeURIComponent(family).replace(/%20/g, "+");

	const values = faceWeight(face).spans.map(({ min, max }) =>
		min === max ? `${min}` : `${min}..${max}`,
	);
	const axisParam = asksForItalics(faceStyle(face))
		? `ital,wght@${values.flatMap((value) => [`0,${value}`, `1,${value}`]).join(";")}`
		: `wght@${values.join(";")}`;

	return `https://fonts.googleapis.com/css2?family=${encodedFamily}:${axisParam}&display=${face.display}`;
}

/** A family name as a descriptor's string holds it. */
const quoted = (text: string): string => `"${escapeCSSString(text)}"`;

/** The metrics-adjusted face named `fallbackFamily`, which stands in for the family while it loads. */
function fallbackFace(fallbackFamily: string, metrics: FontMetrics): FontFaceDescriptors {
	return [
		["font-family", quoted(fallbackFamily)],
		["src", `local(${quoted(metrics.fallback)})`],
		["size-adjust", `${metrics.sizeAdjust}%`],
		["ascent-override", `${metrics.ascent}%`],
		["descent-override", `${metrics.descent}%`],
		["line-gap-override", `${metrics.lineGap}%`],
	];
}

/**
 * The `@font-face` of a file face, its `src` pointing at the font binary. The
 * source was checked when the directive was read (RI-1201), and so was the
 * style (RI-1203). The URL is escaped as a CSS string, which also neutralizes
 * the newlines, CR and NUL no quoted string may hold.
 */
function fileFace(family: string, face: FileFace): FontFaceDescriptors {
	const { url } = face.source;
	const style = faceStyleText(faceStyle(face));
	const descriptors: TokenDeclaration[] = [
		["font-family", quoted(family)],
		["src", `url(${quoted(url)}) format("${inferFontFormat(url)}")`],
		["font-weight", faceWeight(face).text],
	];
	if (style !== "normal") descriptors.push(["font-style", style]);
	descriptors.push(["font-display", face.display]);
	if (face.unicodeRange) descriptors.push(["unicode-range", face.unicodeRange]);
	return descriptors;
}

/**
 * What `slot` writes to load its font. A `google` or `local` slot writes a
 * metrics-adjusted fallback face when its metrics are found (fonts/metrics.ts),
 * then its Google face's import or one `@font-face` per file; any other kind
 * loads nothing.
 */
export function slotFaces(slot: FontSlot): SlotFaces {
	if (slot.kind !== "google" && slot.kind !== "local") return LOADS_NOTHING;
	const metrics = slotMetrics(slot);
	const fontFaces: FontFaceDescriptors[] = [];
	let fallbackFamily: string | null = null;
	if (metrics.kind === "found") {
		fallbackFamily = `${slot.family} Fallback`;
		fontFaces.push(fallbackFace(fallbackFamily, metrics.metrics));
	}
	if (slot.kind === "google") {
		return { imports: [googleFontsUrl(slot.family, slot.face)], fontFaces, fallbackFamily };
	}
	for (const face of slot.faces) fontFaces.push(fileFace(slot.family, face));
	return { imports: [], fontFaces, fallbackFamily };
}
