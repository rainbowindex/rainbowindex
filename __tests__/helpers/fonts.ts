/**
 * Font slots and faces for a test: built the way the `@font` parser builds each
 * arm (directives/font-slot-build.ts), with a weight and a style written as `@font`
 * writes them and read as it reads them, and a reader that checks which arm a
 * slot is before a test reads its fields ({@link slotOf}). Beside them, the
 * Google stylesheet URL a face loads, and the Google font resolver as a new
 * process has it.
 */

import { expect, vi } from "vitest";
import { readFaceStyle, readFaceWeight } from "../../src/fonts/face-grammar.js";
import { slotFaces } from "../../src/fonts/faces.js";
import type { GoogleFontResolver } from "../../src/fonts/google/index.js";
import {
	type FaceDescriptors,
	type FaceStyle,
	type FaceWeight,
	type FamilySlot,
	type FileFace,
	type FontFace,
	type FontSlot,
	faceStyleText,
	type GoogleFace,
	type GoogleSlot,
	isSpanned,
	type LoadedSlot,
	type LocalSlot,
	type StackSlot,
	type SystemSlot,
} from "../../src/fonts/model.js";
import { freshImport } from "./modules.js";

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
 * `slot`, after asserting it is the `kind` arm, typed as that arm: a test that
 * expected a Google slot and got a local one fails on the kind, named, rather
 * than crashing on a field the arm does not have.
 *
 *     expect(slotOf(slots.sans, "google").face.weight).toBe(…);
 */
export function slotOf<K extends FontSlot["kind"]>(
	slot: FontSlot | undefined,
	kind: K,
): Extract<FontSlot, { readonly kind: K }> {
	expect(slot?.kind, "the slot's kind").toBe(kind);
	return slot as Extract<FontSlot, { readonly kind: K }>;
}

/**
 * A slot as a test reads it: whichever arm it is, with every arm's fields
 * typed as present. They are not: a field the slot's arm does not have reads
 * as undefined, and reading past it — `view(slot).faces[0]` on a Google slot —
 * throws a `TypeError` rather than failing an assertion.
 */
export type SlotView = FontSlot &
	Omit<FamilySlot, "slot"> &
	Pick<LoadedSlot, "metrics"> & { readonly face: GoogleFace; readonly faces: FontFace[] };

/**
 * `slot`, read as a {@link SlotView} by a bare cast. Its one reader left is
 * `readFontSlots` (helpers/directive-bodies.ts), whose slots the font suites
 * read across arms.
 *
 * @deprecated Use {@link slotOf}, which checks the kind it reads as.
 */
export const view = (slot: FontSlot): SlotView => slot as SlotView;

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

/**
 * The Google font resolver every build runs (`resolveGoogleFonts`), as a new
 * process starts with it: its module loaded afresh, so it holds no metadata an
 * earlier load found, finding the cache under `cwd` as its working directory.
 * It reads its policy from the environment and fetches through the global
 * `fetch`, so a test stubs those. Call it in a test.
 */
export async function freshGoogleFontResolver(cwd: string): Promise<GoogleFontResolver> {
	const { resolveGoogleFonts } = await freshImport(() => import("../../src/fonts/google/index.js"));
	vi.spyOn(process, "cwd").mockReturnValue(cwd);
	return resolveGoogleFonts;
}
