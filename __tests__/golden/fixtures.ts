/**
 * The golden fixtures, and how one compiles. Both suites in this directory read
 * them: `golden.test.ts` diffs each against its committed `expected.css`, and
 * `formatted.test.ts` compiles each again after a formatter has run over it.
 * Between them the fixtures write every directive the package publishes, which
 * `golden.test.ts` holds them to.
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
 * Determinism: fonts resolve as written (`KEEP_FONTS`, helpers/engine/stylesheet.ts),
 * so no fixture reaches the network and output never depends on what Google Fonts returns
 * today. `mode: "postcss"` runs the real plugin, which scans the fixture's own
 * `sources/` from the fixture directory as cwd.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "tinyglobby";
import type { SourceEntry } from "../../src/compile/index.js";
import { runPostcss } from "../helpers/engine/postcss.js";
import { type CompiledStylesheet, compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";

export const FIXTURES_DIR = fileURLToPath(new URL("fixtures", import.meta.url));

export const FIXTURES: readonly string[] = readdirSync(FIXTURES_DIR, { withFileTypes: true })
	.filter((dirent) => dirent.isDirectory())
	.map((dirent) => dirent.name)
	.sort();

/** How a fixture compiles: as a project, or through the real PostCSS plugin. */
const MODES = ["project", "postcss"] as const;

type FixtureMode = (typeof MODES)[number];

/**
 * The fixture's mode, from `fixture.json`: "project" when there is none, or it
 * names none. A file that is there and does not parse, or names a mode that is
 * not one of {@link MODES}, throws: read as absent, it would quietly switch the
 * fixture to project mode.
 */
function modeOf(dir: string): FixtureMode {
	const file = join(dir, "fixture.json");
	if (!existsSync(file)) return "project";
	const { mode = "project" } = JSON.parse(readFileSync(file, "utf8")) as { mode?: unknown };
	if (!MODES.includes(mode as FixtureMode)) {
		throw new Error(`${file}: "mode" is ${JSON.stringify(mode)}, not one of ${MODES.join(", ")}`);
	}
	return mode as FixtureMode;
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
export type CompiledReading = Pick<CompiledStylesheet, "css" | "codes" | "theme">;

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

/**
 * The fixture in `dir`, compiled: the stylesheet its mode writes, with the
 * theme and codes of the same entry compiled as a project — what the plugin
 * hands back says neither.
 */
export async function readFixture(dir: string): Promise<CompiledReading> {
	const project = await compileEntry(dir);
	return modeOf(dir) === "postcss" ? { ...project, css: await compilePlugin(dir) } : project;
}

/**
 * The CSS the fixture in `dir` writes — its entry and every stylesheet beside
 * it, the committed output aside — with its comments left out, so a directive
 * a comment names is not one the fixture writes.
 */
export function writtenCSS(dir: string): string {
	return globSync("**/*.css", { cwd: dir, absolute: true, ignore: ["expected.css"] })
		.sort()
		.map((path) => readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
		.join("\n");
}

/**
 * What a project whose entry imports only `sheet` compiles to, with no sources:
 * the shipped sheets in `src/styles/`, each checked on its own. `cssPath` names
 * a file beside the sheets that need not exist — only its directory is read, to
 * resolve the import.
 */
export function compileSheet(stylesDir: string, sheet: string): Promise<CompiledReading> {
	return compileStylesheet(entry(`@import "./${sheet}";\n`), [], {
		cssPath: join(stylesDir, "entry.css"),
		sources: [],
	});
}
