/**
 * Where the shipped styles keep what the suites over them check: the themes
 * `rainbowindex/themes/*.css` publishes.
 *
 * Each is read from the disk, and not taken from the build's own list, so a
 * theme the build left out is one these checks still find; a check that
 * shares the build's reading passes the build's mistakes.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { repoPath } from "./repo.js";

/** The folder of the themes `rainbowindex/themes/*.css` publishes. */
export const THEMES = repoPath("src/styles/themes");
/** The default theme, which the suites that need one theme read. */
export const THEME = join(THEMES, "neutral.css");

/** Every shipped theme, as its file name in {@link THEMES}, sorted. */
export function shippedThemes(): string[] {
	return readdirSync(THEMES)
		.filter((name) => name.endsWith(".css"))
		.sort();
}
