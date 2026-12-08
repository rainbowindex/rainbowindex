import { resolve } from "node:path";
import { glob } from "tinyglobby";
import { stop } from "../diagnostics.js";
import { compareCodeUnits } from "../text.js";
import { extractClassesFromSource } from "../scanner/class-extraction.js";
import { readSource } from "../scanner/read-source.js";
import { collect } from "../report.js";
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
	const { cwd } = context;
	const files = [...new Set(await glob(opts.globs, { cwd }))].sort(compareCodeUnits);
	if (files.length === 0) {
		throw stop("RI-1401", `No files matched ${opts.globs.map((g) => `"${g}"`).join(", ")}.`);
	}
	const report = context.terminal("  ");
	for (const file of files) {
		const path = resolve(cwd, file);
		// Said after the file's classes, under them.
		const heard = collect();
		const content = await readSource(path, heard);
		const classes = content === null ? [] : extractClassesFromSource({ path, content }, heard);
		const sorted = [...classes].sort(compareCodeUnits);
		context.out.line(
			`${context.show(path)} (${sorted.length} class${sorted.length === 1 ? "" : "es"})`,
		);
		for (const cls of sorted) context.out.line(`  ${cls}`);
		for (const diagnostic of heard.found) report.report(diagnostic);
	}
}
