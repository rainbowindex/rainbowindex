/**
 * The project's theme as everything outside a compile reads it: a client
 * snapshot, the font preloads beside it, a generated file. The theme is the
 * entry's for every reader, as it is for the compiles it describes — the
 * entry's own, and the one other stylesheets expand against. It is found by the
 * lookup commands run, analyzed as the compile analyzes it, and kept while
 * nothing it rests on changes.
 */

import { megabytes } from "../text.js";
import { type Diagnostic, type DiagnosticError, stop } from "../diagnostics.js";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { findingsAbout } from "../project/entry-findings.js";
import { answered } from "../project/entry-lookup.js";
import { type FileMiss, missClause } from "../project/file-miss.js";
import { type Project, type ProjectReading, restsOn } from "../project/node/project.js";
import { type Stylesheet, stylesheetOf } from "../project/stylesheet.js";
import { analyzeEntry, type EntryAnalysis } from "./analyze.js";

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
	/**
	 * Every file the entry's theme rests on: the entry, each stylesheet its
	 * `@import`s reached, and each config file an alias was read through or
	 * looked for — what a watcher, or a bundler that watches only what a plugin
	 * declares, has to be told.
	 */
	readonly files: readonly string[];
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
		const sheet = stylesheetOf("", undefined, null);
		return { project, entryPath: null, sheet, findings, files: restsOn(project, []) };
	}
	if (entry.kind === "unread") throw entryUnread(entry.path, entry.why);
	const { path, sheet } = entry;
	const files = restsOn(project, [path, ...sheet.inlined.files]);
	return { project, entryPath: path, sheet, findings, files };
}

/**
 * Why the entry the lookup named could not be read, as the stop a command
 * makes rather than build a theme of nothing: RI-1019 for the size, RI-1605 for
 * an entry named and not readable, which is what a named entry that is gone
 * stops with.
 */
function entryUnread(file: string, why: FileMiss): DiagnosticError {
	return why.reason === "too-large"
		? stop("RI-1019", `CSS file "${file}" exceeds ${megabytes(MAX_DIRECTIVE_INPUT_SIZE)} MB limit.`)
		: stop("RI-1605", `CSS file "${file}" ${missClause(why)}.`);
}

/** The project's theme: its entry, read and analyzed. */
export interface ClientTheme extends ProjectEntryRead {
	/** The theme, and what reading it raised — the `@import`s' problems among them, after the analysis's own. */
	readonly analysis: EntryAnalysis;
}

/**
 * The theme of the project `reading` holds — {@link readProjectEntry},
 * analyzed. What the lookup found besides the entry is the reader's to say,
 * ahead of the analysis's own (`findings`): none of it is about the entry's
 * text.
 */
export function clientTheme(reading: ProjectReading): ClientTheme {
	const read = readProjectEntry(reading);
	return { ...read, analysis: analyzeEntry(read.sheet, { kept: true }) };
}
