/**
 * The stylesheets the package ships, read out of `src/styles` so a suite needs
 * no build: the themes `rainbowindex/themes/*.css` publishes, each by its file
 * name; the controls every theme imports; and the Tailwind-default preset.
 *
 * The themes are listed from the disk, not from the build's own list, so a
 * theme the build left out is one these checks still find. A theme imports the
 * controls (`src/styles/controls.css`), so its own text is only its values: a
 * reader that took the file alone would find no `@utility` and no `@custom` in
 * it, and a check over those would pass on an empty list. Every reader here
 * goes through the package's own import inliner, the one a build runs. Every
 * reader that reads a theme says what reading it reported, as the rest of the
 * kit does: `readShippedTheme` returns it, and the quiet readers throw on it.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { inlineDirectiveImports } from "../../../src/project/imports.js";
import { createNodeImportResolver } from "../../../src/project/node/resolve-import.js";
import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { heard, quiet } from "../kit/diagnostics.js";
import { type PostcssOutput, runPostcss } from "./postcss.js";
import { readRepoFile, repoPath } from "../checkout/repo.js";
import { entry } from "../fs/test-project.js";
import { readTheme, type ThemeRead, themeOf } from "./theme.js";

/** The folder of the themes `rainbowindex/themes/*.css` publishes. */
export const THEMES: string = repoPath("src/styles/themes");

/** The file name of the default theme, which the suites that need one theme read. */
export const DEFAULT_THEME = "neutral.css";

/** Every shipped theme, as its file name in {@link THEMES}, sorted. */
export function shippedThemes(): string[] {
	return readdirSync(THEMES)
		.filter((name) => name.endsWith(".css"))
		.sort();
}

/**
 * The text of the stylesheet at `path`, with every `@import` it makes inlined
 * as a build inlines it. A stylesheet whose imports report anything throws,
 * listing what they said.
 */
export function inlinedSheet(path: string): string {
	const inlined = inlineDirectiveImports(readFileSync(path, "utf8"), {
		resolve: createNodeImportResolver({ cwd: dirname(path) }),
		from: path,
	});
	return quiet(
		`inlinedSheet("${path}")`,
		"inlineDirectiveImports()",
		heard(inlined.diagnostics),
		inlined.css,
	);
}

/** The text of the shipped theme `name` (a file name in {@link THEMES}), its imports inlined. */
export function themeText(name: string = DEFAULT_THEME): string {
	return inlinedSheet(join(THEMES, name));
}

/** The theme a build reads from the shipped theme `name`, and everything reading it reported. */
export function readShippedTheme(name: string = DEFAULT_THEME): ThemeRead {
	return readTheme(themeText(name));
}

/**
 * `css` compiled after the shipped theme `name` the way an app's entry
 * compiles it — the engine, then the theme with its imports inlined, then
 * `css` — with no sources scanned, which the run reports (RI-1401) beside
 * whatever else it says. Pasted as the file stands, the theme's own `@import`
 * of the controls would be left in the compiled sheet for a bundler to follow.
 */
export async function compileAfterTheme(
	css = "",
	name: string = DEFAULT_THEME,
): Promise<PostcssOutput> {
	return runPostcss(entry(`${themeText(name)}\n${css}`), { cwd: THEMES, sources: [] });
}

/** The controls every shipped theme imports. */
export const CONTROLS: string = repoPath("src/styles/controls.css");

/**
 * The controls read on their own as the compiler reads them, their sections
 * inlined: their `@utility` and `@custom` blocks, which every theme defines by
 * importing them. They name roles a theme fills, so read alone they resolve
 * none. Reading them that warns throws, as {@link themeOf} does.
 */
export function controlsTheme(): ResolvedTheme {
	return themeOf(inlinedSheet(CONTROLS));
}

/**
 * The Tailwind-default preset's text (src/styles/tailwind.css). It is what
 * gives the shadow, blur and type families their named sizes, so a sweep over
 * a theme built from it compiles a full surface rather than a bare one.
 */
export const PRESET: string = readRepoFile("src/styles/tailwind.css");

/**
 * The theme a stylesheet importing rainbowindex, then the preset, then `extra`
 * declares. A stylesheet that warns throws, as {@link themeOf} does.
 */
export function presetTheme(extra = ""): ResolvedTheme {
	return themeOf(entry(`${PRESET}\n${extra}`));
}
