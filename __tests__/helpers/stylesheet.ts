/**
 * One stylesheet through the whole pipeline — directives, `@apply` lists, the
 * token layer, fonts and assembly — as `compileProject` runs it, with nothing
 * read from the network, and from disk only what the test names.
 *
 * The suites that assert on a whole build each spelled the same call: no
 * import resolver, so an `@import` stays as written, and a font resolver that
 * hands the slots back as `@font` wrote them ({@link KEEP_FONTS}), so a
 * `from google` slot fetches nothing and a test reads exactly what the
 * stylesheet states. A suite that needs one more option passes it through
 * rather than writing the call again — the call it writes out inherits the
 * Google resolver, one `@font` away from a test that reaches the network.
 *
 * A scanned build — the CLI's and the PostCSS plugin's, over a project folder —
 * is {@link scannedBuild}, under the same rule.
 */

import { type CompileProjectOptions, compileProject } from "../../src/compile/index.js";
import type { CompileProjectResult, FontResolver } from "../../src/compile/pipeline.js";
import {
	type CompileScannedProjectOptions,
	compileScannedProject,
	type EntryCompilation,
} from "../../src/compile/scan.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { type Heard, heard } from "./diagnostics.js";
import { type ProjectFiles, testProject } from "./test-project.js";

/**
 * The font resolver a test compiles with: each slot as `@font` wrote it, no
 * provider asked. Pass it wherever a call outside the kit takes `resolveFonts`.
 */
export const KEEP_FONTS: FontResolver = (fonts) => fonts;

/** A build's result, and what it reported: each diagnostic's message, and its code. */
export interface CompiledStylesheet extends CompileProjectResult, Heard {}

/**
 * What a whole build takes besides the CSS and the authored classes: every
 * `compileProject` option, each defaulting as below.
 */
export type StylesheetOptions = Omit<CompileProjectOptions, "css" | "classNames">;

/**
 * Compile `css` with `classNames` as the authored classes. Every diagnostic is
 * on the result (`codes`, `warnings`); none throws.
 *
 * `options` reach `compileProject` as given, over two defaults: fonts are kept
 * as written ({@link KEEP_FONTS}), and imports resolve only once `cssPath`
 * names the entry's file — with none, an `@import` stays as written, and
 * nothing is read from disk. `sources` are scanned as markup is.
 *
 *     compileStylesheet(css, ["p-4"]);
 *     compileStylesheet(css, [], { processCssFunctions: false });
 *     compileStylesheet(css, [], { cssPath: entry, sources: [{ path, content }] });
 */
export async function compileStylesheet(
	css: string,
	classNames: Iterable<string> = [],
	options: StylesheetOptions = {},
): Promise<CompiledStylesheet> {
	const result = await compileProject({
		...options,
		resolveFonts: options.resolveFonts ?? KEEP_FONTS,
		css,
		classNames,
	});
	return { ...result, ...heard(result) };
}

/** What a scanned build takes besides its entry and project, each defaulting as below. */
export interface ScannedBuildOptions
	extends Partial<Omit<CompileScannedProjectOptions, "sheet" | "cwd">> {
	/** The entry's path, for its relative `@import`s and what its diagnostics name; none by default. */
	readonly cssPath?: string;
}

/** A scanned build's compile, what it reported, and the surface's whole answer. */
export interface ScannedBuild extends CompileProjectResult, Heard {
	/** The project folder the build scanned. */
	readonly cwd: string;
	/** What `compileScannedProject` answered, `compiled` included. */
	readonly entry: EntryCompilation;
}

/**
 * Compile `css` as the entry of a scanned project — the folder `project` names,
 * or a fresh `testProject` holding `project`'s files — the way the CLI and the
 * PostCSS plugin build one: its `@import`s resolved in that folder, its
 * `@source`s and `surfacePatterns` scanned there.
 *
 * Fonts are kept as written ({@link KEEP_FONTS}), and an invalid surface
 * pattern is reported by nobody unless `onInvalidPattern` says otherwise.
 *
 *     const { codes } = await scannedBuild(entry(""), { "src/app.tsx": app });
 *     const again = await scannedBuild(css, first.cwd);
 */
export async function scannedBuild(
	css: string,
	project: string | ProjectFiles = {},
	{ cssPath, ...options }: ScannedBuildOptions = {},
): Promise<ScannedBuild> {
	const cwd = typeof project === "string" ? project : testProject(project);
	const answer = await compileScannedProject({
		...options,
		resolveFonts: options.resolveFonts ?? KEEP_FONTS,
		onInvalidPattern: options.onInvalidPattern ?? (() => undefined),
		sheet: stylesheetOf(css, cssPath, createNodeImportResolver({ cwd })),
		cwd,
	});
	return { ...answer.compiled, ...heard(answer.compiled), cwd, entry: answer };
}
