/**
 * The project's entry and theme as a command reads them: the entry, for a
 * command that compiles it, and the theme a client bundle publishes
 * (`clientTheme`), for one that writes something from it — through
 * {@link themeFilePlan} when what it writes is files. Whatever the read raised
 * is said the same way by every command, the lookup's findings first.
 */

import { resolve } from "node:path";
import type { EntryAnalysis } from "../compile/analyze.js";
import { clientTheme, type ProjectEntryRead } from "../compile/client-theme.js";
import type { Diagnostic } from "../diagnostics.js";
import { nodeReading, type ProjectReading } from "../project/project.js";
import type { Report } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { CliContext } from "./context.js";
import { type GeneratedFormat, generatedFile } from "./generated.js";
import { type Plan, plan } from "./plan.js";
import type { Said } from "./say.js";

/** The project in `cwd` as a command reads it, with the entry `--css` names, if it names one. */
export function readingOf(opts: { cssFile?: string }, cwd: string): ProjectReading {
	return nodeReading(cwd, { named: opts.cssFile });
}

/**
 * Say through `out` what the lookup found besides the entry (`findings`), then
 * what `sink` holds: what was made of the entry.
 */
export function sayRead(
	out: Report,
	{ findings }: Pick<ProjectEntryRead, "findings">,
	sink: { readonly diagnostics: readonly Diagnostic[] },
): void {
	for (const found of [...findings, ...sink.diagnostics]) out.report(found);
}

/**
 * The project's theme, with every warning the read and the analysis raised said,
 * `@import` problems among them. `source` names the entry the way a generated
 * file's header does.
 */
export function loadProjectAnalysis(
	opts: { cssFile?: string },
	context: CliContext,
): { analysis: EntryAnalysis; source: string } {
	const theme = clientTheme(readingOf(opts, context.cwd));
	sayRead(context.out, theme, theme.analysis.sink);
	return {
		analysis: theme.analysis,
		source: theme.entryPath === null ? "no CSS entry found" : context.show(theme.entryPath),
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
		const { analysis, source } = loadProjectAnalysis(opts, context);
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
