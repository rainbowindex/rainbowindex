import { dirname } from "node:path";
import { createNodeImportResolver } from "../project/resolve-import.js";
import type { ImportResolver } from "../project/resolver.js";
import { stylesheetOf } from "../project/stylesheet.js";
import { extractClassesFromSource } from "../scanner/class-extraction.js";
import { type CompileProjectResult, compileEntry, type EntryChoices } from "./pipeline.js";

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
 * How a headless compile's `@import`s become files: the caller's resolver,
 * read as the lookup it is once here, or the filesystem around `cssPath` when
 * it names one. A bare CSS string with no path has no base a relative
 * specifier could resolve against, so its imports pass through. The entry's
 * folder is not the project's root, so a root-relative import names no file
 * here: a caller that knows the root passes a resolver that does.
 */
function headlessImports(options: CompileProjectOptions): ImportResolver | null {
	if (options.resolveImport !== undefined) return options.resolveImport;
	if (options.cssPath === undefined) return null;
	return createNodeImportResolver({ cwd: dirname(options.cssPath), root: null });
}

/**
 * Compile a project in memory: an entry, and the classes a caller hands in —
 * as a list, which is authored, or as source texts, which are scanned. The
 * entry is read once, as the stylesheet at `cssPath` through
 * {@link headlessImports}, and compiled as `options` choose (`compileEntry`).
 */
export async function compileProject(
	options: CompileProjectOptions,
): Promise<CompileProjectResult> {
	const sheet = stylesheetOf(options.css, options.cssPath, headlessImports(options));
	return compileEntry(sheet, options, (analysis) => {
		// A caller-supplied list is authored; `sources` content is scanned text.
		const authored = new Set(options.classNames ?? []);
		const scanned: string[] = [];
		for (const source of options.sources ?? []) {
			scanned.push(...extractClassesFromSource(source, analysis.sink));
		}
		return { classes: [...authored, ...scanned], authored };
	});
}
