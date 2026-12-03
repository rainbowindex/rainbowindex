/**
 * The project's theme as everything outside a compile reads it: the snapshot a
 * client bundle publishes — `rainbowindex generate-snapshot`, the Vite plugin's
 * virtual module, the unplugin adapter's — the font preloads beside it, and the
 * `generate-*` commands.
 *
 * The theme is the entry's for every reader, as it is for the compiles it
 * describes: the entry's own, and the one other stylesheets expand against
 * (compile/reference-theme.ts). It is found by the lookup commands run, and kept
 * while nothing it rests on changes (project/project.ts).
 */

import { megabytes } from "../text.js";
import { type Diagnostic, type DiagnosticError, stop } from "../diagnostics.js";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { findingsAbout } from "../project/entry-findings.js";
import { answered } from "../project/entry-lookup.js";
import type { SheetMiss } from "../project/entry-sheets.js";
import { type Project, type ProjectReading, restsOn } from "../project/project.js";
import { type Stylesheet, stylesheetOf } from "../project/stylesheet.js";
import { analyzeEntryMemo, type EntryAnalysis } from "./analyze.js";

/** The project's entry, read: what every reader of its theme starts from. */
export interface ProjectEntryRead {
	readonly project: Project;
	/** The entry's path, or `null` when the project has none — the theme is then the built-in defaults. */
	readonly entryPath: string | null;
	/**
	 * The entry as the project read it — an empty text from nowhere when there
	 * is none — which is what a compile of it is handed.
	 */
	readonly sheet: Stylesheet;
	/**
	 * What the lookup found besides the entry, as the commands say it — ahead of
	 * what is built from the entry, since none of it is about the entry's text.
	 */
	readonly findings: readonly Diagnostic[];
}

/**
 * The project `reading` holds, with its entry as the lookup read it. Where the
 * lookup found the entry and could not read it, the caller stops with why
 * ({@link entryUnread}). So does a `rainbowindex.json` that cannot be used
 * (RI-1613) and a named entry that is not there (RI-1605) — where every
 * command stops, every reader of the theme stops too.
 */
export function readProjectEntry(reading: ProjectReading): ProjectEntryRead {
	const project = reading.project();
	const lookup = answered(project.lookup);
	const { entry } = lookup;
	const findings = findingsAbout(lookup);
	if (entry === null) {
		return { project, entryPath: null, sheet: stylesheetOf("", undefined, null), findings };
	}
	if (entry.kind === "unread") throw entryUnread(entry.path, entry.why);
	return { project, entryPath: entry.path, sheet: entry.sheet, findings };
}

/**
 * Why the entry the lookup named could not be read, as the stop a command
 * makes rather than build a theme of nothing: RI-1019 for the size, RI-1605 for
 * an entry named and not readable, which is what a named entry that is gone
 * stops with.
 */
function entryUnread(file: string, why: SheetMiss): DiagnosticError {
	switch (why.reason) {
		case "too-large":
			return stop(
				"RI-1019",
				`CSS file "${file}" exceeds ${megabytes(MAX_DIRECTIVE_INPUT_SIZE)} MB limit.`,
			);
		case "unreadable":
			return stop("RI-1605", `CSS file "${file}" couldn't be read: ${why.message}`);
		case "not-a-file":
			return stop("RI-1605", `CSS file "${file}" is a folder, not a stylesheet.`);
		case "missing":
			return stop("RI-1605", `CSS file "${file}" isn't there.`);
	}
}

/** The project's theme: its entry, read and analyzed. */
export interface ClientTheme extends ProjectEntryRead {
	/** The theme, and what reading it raised — the `@import`s' problems among them, after the analysis's own. */
	readonly analysis: EntryAnalysis;
	/**
	 * Every file the theme rests on: the entry, each stylesheet its `@import`s
	 * reached, and each config file an alias was read through or looked for —
	 * what a bundler that watches only what a plugin declares has to be told.
	 */
	readonly files: readonly string[];
}

/**
 * The theme of the project `reading` holds — {@link readProjectEntry},
 * analyzed. What the lookup found besides the entry is the reader's to say,
 * ahead of the analysis's own (`findings`): none of it is about the entry's
 * text.
 */
export function clientTheme(reading: ProjectReading): ClientTheme {
	const read = readProjectEntry(reading);
	const { entryPath, sheet, project } = read;
	const analysis = analyzeEntryMemo(sheet);
	return {
		...read,
		analysis,
		files: restsOn(project, [...(entryPath === null ? [] : [entryPath]), ...sheet.inlined.files]),
	};
}
