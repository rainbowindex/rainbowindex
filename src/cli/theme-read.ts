/**
 * The project's entry and theme as a command reads them: `build`, which compiles
 * the entry, and the commands that write something from the theme —
 * `generate-types`, `generate-snapshot`, `generate-tokens`, `preload-fonts`. Each
 * says what the read raised the same way, the lookup's findings first, and the
 * three `generate-*` commands write their files through {@link themeFilePlan}.
 */

import { resolve } from "node:path";
import { analyzeEntryMemo, type EntryAnalysis } from "../compile/analyze.js";
import { type ProjectEntryRead, readProjectEntry } from "../compile/client-theme.js";
import type { Diagnostic } from "../diagnostics.js";
import { nodeReading } from "../project/project.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { CliContext } from "./context.js";
import { type GeneratedFormat, generatedFile } from "./generated.js";
import { type Plan, plan } from "./plan.js";
import type { Said } from "./say.js";

/** The entry the project's lookup settles on, read. */
export interface EntryRead extends ProjectEntryRead {
	/**
	 * Says through the context's report what the lookup found (`findings`), then
	 * what `sink` holds: what was made of the entry.
	 */
	say(sink: { readonly diagnostics: readonly Diagnostic[] }): void;
}

export function readThemeEntry(
	opts: { cssFile?: string },
	{ cwd, out: report }: CliContext,
): EntryRead {
	const read = readProjectEntry(nodeReading(cwd, { named: opts.cssFile }));
	return {
		...read,
		say(sink) {
			for (const found of read.findings) report.report(found);
			for (const found of sink.diagnostics) report.report(found);
		},
	};
}

/**
 * The project's theme, with every warning the read and the analysis raised said,
 * `@import` problems among them. `source` names the entry the way a generated
 * file's header does.
 */
export async function loadProjectAnalysis(
	opts: { cssFile?: string },
	context: CliContext,
): Promise<{ analysis: EntryAnalysis; source: string }> {
	const entry = readThemeEntry(opts, context);
	const analysis = analyzeEntryMemo(entry.sheet);
	entry.say(analysis.sink);
	return {
		analysis,
		source: entry.entryPath === null ? "no CSS entry found" : context.show(entry.entryPath),
	};
}

/** What a file written from the theme is rendered from. */
export interface ThemeFileView {
	readonly theme: ResolvedTheme;
	/** Where the file goes: where `-o` says, or the command's default, from the project. */
	readonly path: string;
	/** The entry, as {@link loadProjectAnalysis} names it: what a header says the file is from. */
	readonly source: string;
	/** How a module at the project root imports the file: no extension, as the help spells it. */
	readonly importPath: string;
	/** Say `line` before the files are written: a name the file leaves out, and why. */
	note(line: Said): void;
}

/** A file a command writes from the theme, and the format that tells it for the command's own. */
export interface ThemeFile {
	readonly path: string;
	readonly content: string;
	/** The command's {@link ThemeFileSpec.format} unless the file has one of its own. */
	readonly format?: GeneratedFormat;
}

/** A command that writes files from the theme, as {@link themeFilePlan} reads it. */
export interface ThemeFileSpec<O> {
	/** Where the file goes when `-o` says nowhere, from the project; the only place, for a command without `-o`. */
	readonly file: string;
	/** How the command's files are told from a person's ({@link generatedFile}). */
	readonly format: GeneratedFormat;
	/** Said once the files are written: what is left to the person. */
	readonly after?: readonly Said[];
	files(view: ThemeFileView, opts: O): readonly ThemeFile[];
}

/**
 * The command that writes `files` from the theme: `file` by default, each one
 * kept from a person's (`generatedFile`), what the rendering noted said first.
 */
export function themeFilePlan<O extends { cssFile?: string; output?: string }>(
	spec: ThemeFileSpec<O>,
): (opts: O, context: CliContext) => Promise<Plan> {
	return async (opts, context) => {
		const { analysis, source } = await loadProjectAnalysis(opts, context);
		const path = resolve(context.cwd, opts.output ?? spec.file);
		const notes: Said[] = [];
		const files = spec.files(
			{
				theme: analysis.theme,
				path,
				source,
				importPath: `./${context.show(path).replace(/\.tsx?$/, "")}`,
				note: (line) => notes.push(line),
			},
			opts,
		);
		const edits = await Promise.all(
			files.map((file) =>
				generatedFile(context, file.path, file.content, file.format ?? spec.format),
			),
		);
		return plan({ notes, edits, after: spec.after });
	};
}
