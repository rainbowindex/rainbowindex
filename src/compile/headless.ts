/**
 * The headless compile behind `compileProject` (compile/index.ts): an entry
 * read from a string, and the classes a caller hands in. It answers the entry's
 * whole compile, its sections' kinds included, of which `compileProject`
 * publishes the result.
 */

import { dirname } from "node:path";
import { createNodeImportResolver } from "../project/node/resolve-import.js";
import type { ImportResolver } from "../project/resolver.js";
import { stylesheetOf } from "../project/stylesheet.js";
import { extractClassesFromSource } from "../scanner/class-extraction.js";
import type { CompileProjectOptions } from "./index.js";
import { type CompiledEntry, compileEntry } from "./pipeline.js";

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
export function compileHeadless(options: CompileProjectOptions): Promise<CompiledEntry> {
	const sheet = stylesheetOf(options.css, options.cssPath, headlessImports(options));
	return compileEntry(sheet, options, (_analysis, report) => {
		// A caller-supplied list is authored; `sources` content is scanned text.
		const authored = new Set(options.classNames ?? []);
		const scanned: string[] = [];
		for (const source of options.sources ?? []) {
			scanned.push(...extractClassesFromSource(source, report));
		}
		return { classes: [...authored, ...scanned], authored };
	});
}
