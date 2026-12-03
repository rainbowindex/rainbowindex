/**
 * A theme, in the wire form a client bundle reads.
 *
 * Every producer goes through here — `rainbowindex generate-snapshot`, the Vite
 * plugin's virtual module and the unplugin adapter's, each with the theme
 * `clientTheme` reads (compile/client-theme.ts) — so the steps that define what
 * a snapshot *is* are written once. Two spellings of the same pipeline is how
 * two producers would come to publish different themes for the same stylesheet.
 *
 * Its own module rather than a function in `compile/analyze.ts`: that one is
 * deliberately a leaf, and this needs the engine.
 */

import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { createThemeSnapshot } from "../engine/theme-snapshot.js";
import { serializeSnapshot, type SerializedSnapshot } from "../merge/snapshot.js";

export function snapshotFromTheme(theme: ResolvedTheme): SerializedSnapshot {
	return serializeSnapshot(createThemeSnapshot(theme));
}
