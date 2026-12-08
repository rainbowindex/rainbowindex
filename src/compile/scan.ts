/**
 * The entry compile over a scan of the project, which every build surface
 * shares, so identical input produces byte-identical output on each. Scan order
 * is part of that contract: the user's `@source` patterns first, the surface's
 * own patterns next, auto-discovered dependency safelists last. A surface
 * pattern the glob grammar rejects is RI-1404, said ahead of the scan's own
 * warnings, in words that name the surface's option (`patternLabel`).
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { Stylesheet } from "../project/stylesheet.js";
import { validateGlobPattern } from "../scanner/glob-utils.js";
import type { ScanCache } from "../scanner/scan-cache.js";
import { collectProjectClasses, globSource } from "../scanner/sources.js";
import type { SourceDirective } from "../theme/resolved-theme.js";
import { type CompileProjectResult, compileEntry, type EntryChoices } from "./pipeline.js";
import type { StylesheetCompilation } from "./reference.js";

/** A scanned build: its entry, and the project it scans. */
export interface CompileScannedProjectOptions extends Pick<EntryChoices, "label" | "resolveFonts"> {
	/**
	 * The entry, read once through the reading the surface follows: the
	 * PostCSS pass's sheet — the one its kind decision read, in the pass's
	 * session (project/read-session.ts) — and `build`'s, the one its lookup
	 * read (`readProjectEntry`'s `sheet`).
	 */
	sheet: Stylesheet;
	cwd: string;
	/** Surface-provided glob patterns (CLI positional globs, plugin `sources`). */
	surfacePatterns?: readonly string[];
	/**
	 * What RI-1404 calls a surface pattern it rejects, after the surface's
	 * option: `CLI glob`, `` `sources` `` — "surface" unless given.
	 */
	patternLabel?: string;
	/**
	 * What the scan keeps between builds (scanner/scan-cache.ts): the project
	 * root's own cache by default, the one a watching host attached its watcher
	 * to. A caller that wants a scan of its own hands one in.
	 */
	scanCache?: ScanCache;
}

/**
 * What the compile of a project's entry hands its surface: the compile itself,
 * and — as a referencing compile hands them (`StylesheetCompilation`,
 * compile/reference.ts) — its theme, its sink, and every file whose directives
 * were read through an `@import`, which the compiled theme depends on whether
 * or not the surface keeps the import for a bundler to load.
 */
export interface EntryCompilation extends StylesheetCompilation {
	/** The entry's compile — a referencing stylesheet's is `"referencing"` (compile/reference.ts). */
	readonly kind: "entry";
	readonly compiled: CompileProjectResult;
}

export async function compileScannedProject(
	options: CompileScannedProjectOptions,
): Promise<EntryCompilation> {
	const compiled = await compileEntry(options.sheet, options, (analysis) => {
		// Invalid surface patterns are reported before the discovery and scan
		// warnings collectProjectClasses adds, which is the PostCSS order.
		const surfaceSources: SourceDirective[] = [];
		for (const pattern of options.surfacePatterns ?? []) {
			const error = validateGlobPattern(pattern);
			if (error) {
				analysis.sink.report(patternRejected(error, options.patternLabel));
				continue;
			}
			surfaceSources.push(globSource(pattern));
		}
		return collectProjectClasses(
			analysis.theme.sources,
			surfaceSources,
			options.cwd,
			analysis.sink,
			options.scanCache,
		);
	});
	return {
		kind: "entry",
		compiled,
		theme: compiled.theme,
		sink: compiled.sink,
		imports: options.sheet.inlined.files,
	};
}

/** RI-1404 for a surface pattern the glob grammar rejects, named as the surface names its option. */
function patternRejected(error: string, label = "surface"): Diagnostic {
	return diagnostic("RI-1404", `${label} pattern rejected: ${error}`);
}
