import { stop } from "../diagnostics.js";
import { collect, replay } from "../report.js";
import { extractClassesFromSource } from "../scanner/class-extraction.js";
import { readSourceFiles } from "../scanner/sources.js";
import { compareCodeUnits } from "../text.js";
import type { CliContext } from "./context.js";

/** `rainbowindex scan`'s options: the files, or globs, to show. */
export interface ScanOptions {
	globs: string[];
}

/**
 * Debug view of the class scanner: print exactly what it extracts from each
 * file, so "why doesn't my class generate?" is answerable in seconds. Classes
 * go to stdout (grep-friendly), scanner warnings to the context's terminal, set
 * in under the file they are about, each code's page linked once. No excludes are applied —
 * passing a node_modules dist to inspect a dependency's safelist is a
 * supported use. Globs that match no file stop it, with RI-1401: there is
 * nothing to show.
 */
export async function scanFiles(opts: ScanOptions, context: CliContext): Promise<void> {
	const files = await readSourceFiles(opts.globs, context.cwd, { excludes: "none" });
	if (files.length === 0) {
		throw stop("RI-1401", `No files matched ${opts.globs.map((g) => `"${g}"`).join(", ")}.`);
	}
	const report = context.terminal("  ");
	for (const { path, content, found } of files) {
		// What reading and extracting said is said after the file's classes, under them.
		const heard = collect();
		replay(found, heard);
		const classes = content === null ? [] : extractClassesFromSource({ path, content }, heard);
		const sorted = [...classes].sort(compareCodeUnits);
		context.out.line(
			`${context.show(path)} (${sorted.length} class${sorted.length === 1 ? "" : "es"})`,
		);
		for (const cls of sorted) context.out.line(`  ${cls}`);
		replay(heard.found, report);
	}
}
