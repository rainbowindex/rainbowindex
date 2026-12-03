/**
 * The Tailwind-default preset (src/styles/tailwind.css), read out of `src/` so
 * a suite needs no build. It is what gives the shadow, blur and type families
 * their named sizes, so a sweep over a theme built from it compiles a full
 * surface rather than a bare one.
 */

import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { readRepoFile } from "./repo.js";
import { entry } from "./test-project.js";
import { themeOf } from "./theme.js";

/** The preset's text. */
export const PRESET: string = readRepoFile("src/styles/tailwind.css");

/**
 * The theme a stylesheet importing rainbowindex, then the preset, then `extra`
 * declares. A stylesheet that warns throws, as {@link themeOf} does.
 */
export function presetTheme(extra = ""): ResolvedTheme {
	return themeOf(entry(`${PRESET}\n${extra}`));
}
