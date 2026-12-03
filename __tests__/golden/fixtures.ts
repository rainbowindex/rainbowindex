/**
 * The golden fixtures, and how one compiles. Both suites in this directory read
 * them: `golden.test.ts` diffs each against its committed `expected.css`, and
 * `formatted.test.ts` compiles each again after a formatter has run over it.
 *
 * A fixture is a directory under `fixtures/`:
 *
 *   input.css      the CSS entry
 *   sources/       source files whose classes get scanned (optional)
 *   imports/       files the entry may `@import` (optional; any layout works)
 *   fixture.json   { "mode"?: "project" | "postcss", "note"?: string } (optional;
 *                  `mode` defaults to "project", `note` says what the fixture pins)
 *   expected.css   the committed output — written by the update run
 *
 * Adding one needs no code; the directory listing is the test list.
 *
 * Determinism: fonts resolve as written (`KEEP_FONTS`, helpers/stylesheet.ts),
 * so no fixture reaches the network and output never depends on what Google Fonts returns
 * today. `mode: "postcss"` runs the real plugin, which scans the fixture's own
 * `sources/` from the fixture directory as cwd.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "tinyglobby";
import type { SourceEntry } from "../../src/compile/index.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { runPostcss } from "../helpers/postcss.js";
import { type CompiledStylesheet, compileStylesheet } from "../helpers/stylesheet.js";
import { entry } from "../helpers/test-project.js";

export const FIXTURES_DIR = fileURLToPath(new URL("fixtures", import.meta.url));

export const FIXTURES: readonly string[] = readdirSync(FIXTURES_DIR, { withFileTypes: true })
	.filter((dirent) => dirent.isDirectory())
	.map((dirent) => dirent.name)
	.sort();

interface FixtureConfig {
	mode?: "project" | "postcss";
	note?: string;
}

/**
 * `fixture.json`, or the defaults when there is none. A file that is there and
 * does not parse throws: read as absent, it would quietly switch the fixture
 * to project mode.
 */
function readConfig(dir: string): FixtureConfig {
	const file = join(dir, "fixture.json");
	return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as FixtureConfig) : {};
}

/** Every file under `sources/`, path-sorted so scan order is stable. */
function readSources(dir: string): SourceEntry[] {
	return globSync("sources/**", { cwd: dir, absolute: true })
		.sort()
		.map((path) => ({ path, content: readFileSync(path, "utf8") }));
}

/**
 * A compile, and what it holds past its stylesheet: the theme and what it
 * reported. A token no class asks for is pruned from the CSS, so the stylesheet
 * alone cannot show that one was lost.
 */
export interface CompiledReading {
	readonly css: string;
	readonly codes: readonly string[];
	readonly theme: ResolvedTheme;
}

const readingOf = ({ css, codes, theme }: CompiledStylesheet): CompiledReading => ({
	css,
	codes,
	theme,
});

/**
 * The fixture in `dir`, compiled as a project. `cssPath` is what turns on
 * @import inlining, and it is what a real project has — a fixture that imports
 * a token file exercises the same path a build does, rather than a headless
 * special case.
 */
function compileEntry(dir: string): Promise<CompiledStylesheet> {
	const path = join(dir, "input.css");
	return compileStylesheet(readFileSync(path, "utf8"), [], {
		cssPath: path,
		sources: readSources(dir),
	});
}

/**
 * The fixture in `dir`, through the real plugin. The plugin does its own
 * scanning: cwd is the fixture, and the entry's own `@source` globs point at
 * `sources/`.
 */
async function compilePlugin(dir: string): Promise<string> {
	const path = join(dir, "input.css");
	return (await runPostcss(readFileSync(path, "utf8"), { cwd: dir, from: path })).css;
}

/** The stylesheet the fixture in `dir` compiles to. */
export async function compileFixture(dir: string): Promise<string> {
	return readConfig(dir).mode === "postcss" ? compilePlugin(dir) : (await compileEntry(dir)).css;
}

/**
 * The fixture in `dir` as {@link compileFixture} writes it, with the theme and
 * codes of the same entry compiled as a project: what the plugin hands back
 * says neither.
 */
export async function readFixture(dir: string): Promise<CompiledReading> {
	const project = await compileEntry(dir);
	const css = readConfig(dir).mode === "postcss" ? await compilePlugin(dir) : project.css;
	return { ...readingOf(project), css };
}

/**
 * What a project whose entry imports only `sheet` compiles to, with no sources:
 * the shipped sheets in `src/styles/`, each checked on its own. `cssPath` names
 * a file beside the sheets that need not exist — only its directory is read, to
 * resolve the import.
 */
export async function compileSheet(stylesDir: string, sheet: string): Promise<CompiledReading> {
	return readingOf(
		await compileStylesheet(entry(`@import "./${sheet}";\n`), [], {
			cssPath: join(stylesDir, "entry.css"),
			sources: [],
		}),
	);
}
