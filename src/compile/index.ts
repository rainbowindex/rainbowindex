import type { ImportResolver } from "../project/resolver.js";
import { compileHeadless } from "./headless.js";
import type { CompileProjectResult, EntryChoices } from "./pipeline.js";

export interface SourceEntry {
	path?: string;
	content: string;
}

export interface CompileProjectOptions
	extends Pick<EntryChoices, "resolveFonts" | "processCssFunctions"> {
	css: string;
	/** Path of the CSS entry — the base for relative `@import`s, and what the `@apply` diagnostics name. */
	cssPath?: string;
	sources?: Iterable<SourceEntry>;
	classNames?: Iterable<string>;
	/**
	 * How `@import` specifiers become files, so directives in imported files
	 * are read. Defaults to the filesystem once `cssPath` says where the entry
	 * lives; with neither, imports pass through untouched as they always have.
	 * Pass `null` to keep that behavior even when `cssPath` is set.
	 */
	resolveImport?: ImportResolver | null;
}

/**
 * Compile a project in memory: an entry, and the classes a caller hands in —
 * as a list, which is authored, or as source texts, which are scanned
 * (compile/headless.ts).
 */
export async function compileProject(
	options: CompileProjectOptions,
): Promise<CompileProjectResult> {
	return (await compileHeadless(options)).compiled;
}
