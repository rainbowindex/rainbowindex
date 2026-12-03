/**
 * The weight check — whether a loaded font renders a weight a class asks for
 * (RI-1504, utilities/font.ts), and the inventory its message quotes. The
 * editor asks it as the compiler does (editor/index.ts). It reads a face's
 * weight as `@font` read it (fonts/model.ts' `FaceWeight`), and nothing else.
 */

import {
	type FontFace,
	type FontSlot,
	faceWeight,
	type LoadedSlot,
	loadsFont,
	type WeightSpan,
} from "./model.js";

/** The faces of a slot that loads a font: a Google slot's one, or each file of a local slot. */
function facesOf(slot: LoadedSlot): readonly FontFace[] {
	return slot.kind === "google" ? [slot.face] : slot.faces;
}

/** A span as a message writes it: `300 to 900`, or `400`. */
const describeSpan = ({ min, max }: WeightSpan): string =>
	min === max ? `${min}` : `${min} to ${max}`;

/**
 * Whether any loaded font can render `weight` — the check behind RI-1504.
 *
 * A slot's faces are the authority: their `weight` descriptor is exactly what
 * the emitted @font-face (or the Google URL) asks for, so a weight outside it
 * is a weight the browser has to synthesize.
 *
 * Deliberately fails open, since `font-<n>` names no family and a page can
 * load several: no faces to check, a slot that loads no font (the OS font, or
 * whatever a variable names, carries every weight), a face whose weight is a
 * call (`var(--w)`, which covers no weight this can read), or a single covering
 * slot all count as available.
 */
export function weightIsLoaded(weight: number, fonts: readonly FontSlot[]): boolean {
	let checked = false;
	for (const slot of fonts) {
		if (!loadsFont(slot)) return true;
		for (const face of facesOf(slot)) {
			const { spans } = faceWeight(face);
			if (spans.length === 0) return true;
			checked = true;
			if (spans.some(({ min, max }) => weight >= min && weight <= max)) return true;
		}
	}
	return !checked;
}

/** One slot's weights, as `300 to 900` or `400, 700`. Empty when the slot loads
 *  no font of its own (system, manual, reference), which imposes no limit. */
export function describeSlotWeights(slot: FontSlot): string {
	if (!loadsFont(slot)) return "";
	const ranges = new Set<string>();
	for (const face of facesOf(slot)) {
		for (const span of faceWeight(face).spans) ranges.add(describeSpan(span));
	}
	return [...ranges].join(", ");
}

/** Human-readable weight inventory for the RI-1504 message:
 *  `Inter 300 to 900; Fira Code 400, 700`. */
export function describeLoadedWeights(fonts: readonly FontSlot[]): string {
	const parts: string[] = [];
	for (const slot of fonts) {
		if (!loadsFont(slot)) continue;
		const weights = describeSlotWeights(slot);
		if (weights) parts.push(`${slot.family} ${weights}`);
	}
	return parts.join("; ");
}
