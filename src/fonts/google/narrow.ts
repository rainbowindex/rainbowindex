/**
 * The narrowing of a Google slot's defaults to what its family ships, as
 * Google's metadata says: a pure function of the slots and the metadata map,
 * with no I/O.
 */

import {
	type FaceStyle,
	type FontSlot,
	faceStyle,
	faceStyleText,
	faceWeight,
	type GoogleSlot,
	keywordStyle,
	type SpannedWeight,
	weightOf,
} from "../model.js";
import type { GoogleFontMeta, GoogleFontMetadata } from "./client.js";

/**
 * The weights a family can be asked for, built from the metadata's numbers
 * ({@link weightOf}): the `wght` axis as a range when the family is variable,
 * and otherwise the weights of its files as a list. Google rejects a range on a
 * static family, and serves only the listed weights that exist.
 */
function availableWeight(meta: GoogleFontMeta): SpannedWeight | null {
	const wght = meta.axes?.find((a) => a.tag === "wght");
	if (wght && wght.start !== wght.end) {
		return weightOf({ min: Math.min(wght.start, wght.end), max: Math.max(wght.start, wght.end) });
	}
	const weights = [...new Set([...meta.uprightWeights, ...meta.italicWeights])].sort(
		(a, b) => a - b,
	);
	const [first, ...rest] = weights.map((weight) => ({ min: weight, max: weight }));
	// A family that lists no file has no weight to narrow to: the default stands.
	return first === undefined ? null : weightOf(first, ...rest);
}

/** The styles a family ships files in, as a Google face's `style`. */
function availableStyle(meta: GoogleFontMeta): FaceStyle {
	if (meta.italicWeights.length === 0) return keywordStyle("normal");
	return meta.uprightWeights.length === 0
		? keywordStyle("italic")
		: keywordStyle("normal", "italic");
}

/**
 * `slot` with its face's unset weight and style narrowed to what `meta` says
 * the family ships, or `slot` itself when that changes nothing. A weight or style
 * the author wrote is set on the face and is never touched.
 */
function narrowedSlot(slot: GoogleSlot, meta: GoogleFontMeta): GoogleSlot {
	const { face } = slot;
	const weight = availableWeight(meta);
	const style = availableStyle(meta);
	const narrowsWeight =
		weight !== null && face.weight === undefined && faceWeight(face).text !== weight.text;
	const narrowsStyle =
		face.style === undefined && faceStyleText(faceStyle(face)) !== faceStyleText(style);
	if (!narrowsWeight && !narrowsStyle) return slot;
	return {
		...slot,
		face: {
			...face,
			...(narrowsWeight ? { weight } : {}),
			...(narrowsStyle ? { style } : {}),
		},
	};
}

/**
 * Narrow optimistic Google font defaults (weight "100 900", style "normal italic")
 * on each google slot to what `metadata` says the family ships. A family the
 * metadata does not list keeps its defaults.
 *
 * Identity contract: when no slot changes, the ORIGINAL array is returned, so a
 * theme kept by its fonts' identity is kept.
 */
export function narrowGoogleSlots(
	fonts: readonly FontSlot[],
	metadata: GoogleFontMetadata,
): readonly FontSlot[] {
	const refreshed = fonts.map((slot) => {
		if (slot.kind !== "google") return slot;
		const meta = metadata.get(slot.family);
		return meta === undefined ? slot : narrowedSlot(slot, meta);
	});
	return refreshed.every((slot, i) => slot === fonts[i]) ? fonts : refreshed;
}
