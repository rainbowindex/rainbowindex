/**
 * A build's scan of a project (`collectProjectClasses`), as the project-scan
 * suites read it: the classes and authored classes it found, and what it
 * reported, in the kit's one shape (`Said`: `found`, `warnings`, `codes`).
 *
 * The scan reports into a `DiagnosticSink`, the compile's own sink, so what
 * a test reads is deduplicated and held to a budget as a compile's warnings
 * are, and a sink that carries `ri-disable` comments can be handed in.
 */

import type { ScanCache } from "../../src/scanner/scan-cache.js";
import { collectProjectClasses, type ScannedClasses } from "../../src/scanner/sources.js";
import { DiagnosticSink } from "../../src/sink.js";
import type { SourceDirective } from "../../src/theme/resolved-theme.js";
import { heard, type Said } from "../helpers/kit/diagnostics.js";

/** What a project scan takes besides its root and sources. */
export interface ProjectScanOptions {
	/** The cache to scan through; the root's own (`scanCacheFor`) by default. */
	readonly cache?: ScanCache;
	/** The sink the scan reports into; a fresh one, which silences nothing, by default. */
	readonly sink?: DiagnosticSink;
}

/** What a project scan found, and what it reported into its sink. */
export interface ProjectScan extends ScannedClasses, Said {}

/**
 * Scan `root` for `sources` — the default patterns when there are none — and
 * the dependency globs its packages advertise, as a build does.
 *
 *     const { classes, codes } = await scanProject(root, [globSource("src/*.tsx")]);
 */
export async function scanProject(
	root: string,
	sources: readonly SourceDirective[] = [],
	{ cache, sink = new DiagnosticSink() }: ProjectScanOptions = {},
): Promise<ProjectScan> {
	const scanned = await collectProjectClasses(sources, [], root, sink, cache);
	return { ...scanned, found: sink.diagnostics, ...heard(sink) };
}
