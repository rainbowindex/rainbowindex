/**
 * A shipped theme as the compiler reads it, and a stylesheet compiled after one
 * the way an app's entry compiles one. What the compile wrote is read back as
 * every compiled stylesheet is (compiled-css.ts).
 *
 * A theme is one file at one path, and it imports the controls every theme
 * shares (`src/styles/controls.css`), so its own text is only its values: a
 * reader that took the file alone would find no `@utility` and no `@custom` in
 * it, and a check over those would pass on an empty list. Every reader here
 * goes through the package's own import inliner instead, the one a build runs.
 */

import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Root } from "postcss";
import { analyzeProjectCSS, type ProjectAnalysis } from "../../src/compile/analyze.js";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";
import { heard, quiet } from "./diagnostics.js";
import { runPostcss } from "./postcss.js";
import { repoPath } from "./repo.js";
import { entry } from "./test-project.js";

/** The controls every shipped theme imports. */
export const CONTROLS: string = repoPath("src/styles/controls.css");

/**
 * The text of the theme at `path` (or of any stylesheet), with every
 * `@import` it makes inlined as a build inlines it. A stylesheet whose imports
 * report anything throws, listing what they said.
 */
export function themeText(path: string): string {
	const inlined = inlineDirectiveImports(readFileSync(path, "utf8"), {
		resolve: createNodeImportResolver({ cwd: dirname(path) }),
		from: path,
	});
	return quiet(
		`themeText("${path}")`,
		"inlineDirectiveImports()",
		heard(inlined.diagnostics),
		inlined.css,
	);
}

/** The analysis of {@link themeText}: the theme a build reads at `path`, and what it said. */
export function readShippedTheme(path: string): ProjectAnalysis {
	return analyzeProjectCSS(themeText(path));
}

/**
 * The controls every shipped theme imports, read on their own as the compiler
 * reads them: their `@utility` and `@custom` blocks, which every theme
 * defines by importing them. They name roles a theme fills, so read alone they
 * resolve none, and what reading them says is not asked.
 */
export function controlsTheme(): ProjectAnalysis["theme"] {
	return analyzeProjectCSS(readFileSync(CONTROLS, "utf8")).theme;
}

/**
 * The entry an app writes: the engine, then the theme at `theme` (a path) with
 * its imports inlined ({@link themeText}), then `css`. Pasted as the file
 * stands, the theme's own `@import` of the controls would be left in the
 * compiled sheet for a bundler to follow.
 */
export function afterTheme(theme: string, css = ""): string {
	return entry(`${themeText(theme)}\n${css}`);
}

/** `css` compiled after the theme in `theme` (a path), with no sources scanned. */
export async function compileAfterTheme(theme: string, css = ""): Promise<Root> {
	const run = await runPostcss(afterTheme(theme, css), { cwd: dirname(theme), sources: [] });
	return run.result.root;
}
