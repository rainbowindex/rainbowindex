/**
 * Font slots and faces for a test: built the way the `@font` parser builds each
 * arm (directives/font-slot-build.ts), with a weight and a style written as `@font`
 * writes them and read as it reads them, and a reader that checks which arm a
 * slot is before a test reads its fields ({@link slotOf}). Beside them, the
 * Google stylesheet URL a face loads.
 */

import { expect } from "vitest";
import { readFaceStyle, readFaceWeight } from "../../../src/fonts/face-grammar.js";
import { slotFaces } from "../../../src/fonts/faces.js";
import {
	type FaceDescriptors,
	type FaceStyle,
	type FaceWeight,
	type FamilySlot,
	type FileFace,
	type FontSlot,
	faceStyleText,
	type GoogleFace,
	type GoogleSlot,
	isSpanned,
	type LocalSlot,
	type StackSlot,
	type SystemSlot,
} from "../../../src/fonts/model.js";

/** A face's descriptors as `@font` writes them: the weight and style as text. */
export interface FaceInit {
	readonly weight?: string;
	readonly style?: string;
	readonly display?: string;
	readonly unicodeRange?: string;
	readonly preload?: boolean;
}

/** A weight as `@font` reads it; a test that writes one `@font` would refuse is a mistake in the test. */
function weightOfText(text: string): FaceWeight {
	const weight = readFaceWeight(text);
	if (weight === null) throw new Error(`"${text}" names no weight`);
	return weight;
}

/** A style as `@font` reads it, held to the same rule as {@link weightOfText}. */
function styleOf(text: string): FaceStyle {
	const style = readFaceStyle(text);
	if (style === null) throw new Error(`"${text}" names no style`);
	return style;
}

/** A face's own style as a descriptor writes it, or undefined when it has none of its own. */
export function styleText(style: FaceStyle | undefined): string | undefined {
	return style === undefined ? undefined : faceStyleText(style);
}

/** The descriptors `init` writes, read as the parser reads them; `display` defaults to `swap`. */
function descriptors({ weight, style, ...rest }: FaceInit): FaceDescriptors {
	return {
		display: "swap",
		...rest,
		...(weight === undefined ? {} : { weight: weightOfText(weight) }),
		...(style === undefined ? {} : { style: styleOf(style) }),
	};
}

/** A Google slot's face; its weight, if any, covers a span, as `@font` holds a Google face to. */
export function googleFace(init: FaceInit = {}): GoogleFace {
	const { weight, ...rest } = descriptors(init);
	if (weight !== undefined && !isSpanned(weight)) {
		throw new Error(`a Google face's weight covers a span: "${weight.text}" covers none`);
	}
	return { source: { kind: "google" }, ...rest, ...(weight === undefined ? {} : { weight }) };
}

/** A local slot's face, for the file at `url`. */
export function fileFace(url: string, init: FaceInit = {}): FileFace {
	return { source: { kind: "file", url }, ...descriptors(init) };
}

/** A file face's source, the file at `url`. */
export const file = (url: string): FileFace["source"] => ({ kind: "file", url });

/** What a named slot holds, each defaulted as the parser defaults it. */
type FamilyInit = Partial<FamilySlot>;

function family(init: FamilyInit): FamilySlot {
	return {
		slot: init.slot ?? "sans",
		family: init.family ?? "Inter",
		fallback: init.fallback ?? [],
		features: init.features ?? null,
		variation: init.variation ?? null,
	};
}

/** A slot that holds its system stack. */
export function systemSlot(slot = "sans"): SystemSlot {
	return { kind: "system", slot };
}

/** A family the OS loads, or one a variable names. */
export function stackSlot(
	init: FamilyInit & { readonly kind?: StackSlot["kind"] } = {},
): StackSlot {
	return { kind: init.kind ?? "manual", ...family(init) };
}

/** A Google family; its face has the source's defaults unless `face` says otherwise. */
export function googleSlot(
	init: FamilyInit & Partial<Pick<GoogleSlot, "metrics" | "face">> = {},
): GoogleSlot {
	return {
		kind: "google",
		...family(init),
		metrics: init.metrics ?? { kind: "auto" },
		face: init.face ?? googleFace(),
	};
}

/** A family loaded from `faces`. */
export function localSlot(
	init: FamilyInit & Partial<Pick<LocalSlot, "metrics">> & Pick<LocalSlot, "faces">,
): LocalSlot {
	return {
		kind: "local",
		...family(init),
		metrics: init.metrics ?? { kind: "auto" },
		faces: init.faces,
	};
}

/**
 * The arm of a font slot whose kind is `K`, its `kind` narrowed to `K`: a
 * `"manual"` or a `"reference"` slot is a {@link StackSlot}, whose own `kind`
 * is either, so `Extract<FontSlot, { kind: K }>` would find no arm for them.
 */
export type SlotArm<K extends FontSlot["kind"]> = FontSlot & { readonly kind: K };

/**
 * `slot`, after asserting it is the `kind` arm, typed as that arm: a test that
 * expected a Google slot and got a local one fails on the kind, named, rather
 * than crashing on a field the arm does not have.
 *
 *     expect(slotOf(slots.sans, "google").face.weight).toBe(…);
 */
export function slotOf<K extends FontSlot["kind"]>(
	slot: FontSlot | undefined,
	kind: K,
): SlotArm<K> {
	expect(slot?.kind, "the slot's kind").toBe(kind);
	return slot as SlotArm<K>;
}

/**
 * The stylesheet URL a Google face loads, as the build writes it: the one URL
 * a slot of that face imports (`slotFaces`), so a test of the URL reads it
 * through the step a build runs.
 */
export function googleUrlOf(face: GoogleFace, family = "Inter"): string {
	const { imports } = slotFaces(googleSlot({ family, face }));
	expect(imports, "a Google slot's imports").toHaveLength(1);
	return imports[0];
}

/** The CSS API v2 URL every Google face's stylesheet starts with, up to its family. */
export const CSS2 = "https://fonts.googleapis.com/css2?family=";

/** The families `css` imports from Google, each as `Family:axes`, decoded, in order. */
export function css2Families(css: string): string[] {
	return [...css.matchAll(/css2\?family=([^&"]+)/g)].map((match) => decodeURIComponent(match[1]));
}
