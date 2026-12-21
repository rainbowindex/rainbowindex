/**
 * Palettes for the colour suites, written as the `@color` text a project
 * writes and read as the resolver reads it, so a case states its palette in
 * the directive's own grammar rather than in the shape the reader produces:
 * `label: fog-450` rather than the explicit value a stop reference is stored as.
 * Beside them, dark mode turned off.
 */

import type { ColorDefinition } from "../../src/theme/color/colors.js";
import type { DarkModeConfig } from "../../src/theme/dark-mode.js";
import { quiet } from "../helpers/kit/diagnostics.js";
import { parseColorBody } from "../helpers/engine/directive-bodies.js";
import { themeOf } from "../helpers/engine/theme.js";

/**
 * The palette `@color { body }` defines, each colour finished as the resolver
 * finishes it. A body that warns throws: a case that means a warning reads the
 * body with `parseColorBody`, which returns it.
 *
 *     paletteOf("fog: 0 0; label: fog-450;")
 */
export function paletteOf(body: string): Record<string, ColorDefinition> {
	const read = parseColorBody(body);
	return quiet(`paletteOf("${body}")`, "parseColorBody()", read, read.colors);
}

/** Dark mode as `@color dark { mode: off; }` sets it: the light value alone, everywhere. */
export const DARK_OFF: DarkModeConfig = themeOf("@color dark { mode: off; }").darkConfig;
