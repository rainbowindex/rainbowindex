/**
 * Two loaded fonts whose weights are of different kinds, for the two suites
 * that hold a numeric `font-<weight>` to what the fonts provide (RI-1504):
 * the class (typography.test.ts) and the applied class list
 * (applied-font-weights.test.ts). One variable face covering a range, and one
 * static face listing its weights.
 */

import type { FontSlot } from "../../src/fonts/model.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { fileFace, googleFace, googleSlot, localSlot } from "../helpers/engine/fonts.js";

/** Inter in the `sans` slot, one variable face over 300–900. */
export const VARIABLE_SANS = googleSlot({ face: googleFace({ weight: "300 900" }) });

/** Fira Code in the `mono` slot, one static face with exactly 400 and 700. */
export const STATIC_MONO = localSlot({
	slot: "mono",
	family: "Fira Code",
	faces: [fileFace("/fira.woff2", { weight: "400,700" })],
});

/** `theme` with exactly `fonts` loaded. */
export function withFonts(theme: ResolvedTheme, ...fonts: FontSlot[]): ResolvedTheme {
	return { ...theme, fonts };
}
