/**
 * Finding a project's theme from inside a linter.
 *
 * A lint rule that knows what a class *means* needs the compiled theme, and a
 * linter gives it no build context — just a file and a working directory. So
 * this locates the CSS entry the way every command does (the same candidate
 * list, the same activation test), reads it with the same `@import` inliner a
 * build uses, and hands back an `EditorSession` over it: the session the
 * editor toolkit publishes, which answers what the rules ask of a class — the
 * classes the project's own rules style among it — so a rule and an editor
 * host cannot answer differently. This module is the lint host's file access;
 * what it imports beside that is what `rainbowindex/editor` exports.
 *
 * One session is kept per project (project/node/project.ts), because a lint run
 * calls into it once per file and rebuilding the theme each time would dominate
 * the run. The project is read again when a file it rests on changes its mtime
 * — the entry, every file it imports, every config file an alias among those
 * was read from, every candidate path — and a new project is a new session, so
 * a watching linter picks up a token change, or an alias remapped, without a
 * restart.
 */

import { createEditorSession, type EditorSession } from "../../editor/session.js";
import { getOrCreate } from "../../memo.js";
import { findingsAbout } from "../../project/entry-findings.js";
import {
	KEPT_FOR_LINTING,
	nodeReading,
	type Project,
	type ProjectReading,
	type ProjectShelf,
} from "../../project/node/project.js";

export interface ThemeSourceOptions {
	/**
	 * The project's CSS entry, absolute or relative to `cwd`. Set it when the
	 * entry is somewhere the candidate list does not look, or to decide which
	 * file it is; the stylesheets the lookup would have compared it with are
	 * still read, so a second entry beside it is reported (RI-1619). It comes
	 * before `css` in `rainbowindex.json`.
	 */
	css?: string;
	/**
	 * Where the search starts: absolute, or relative to the directory the linter
	 * runs in. Defaults to the linter's working directory.
	 */
	cwd?: string;
}

/**
 * The session a theme-aware rule reads the project at `cwd` through, or null
 * when there is nothing to validate against: no Rainbow Index entry was found,
 * or the project names one that cannot be used (RI-1613, RI-1605). `cwd` is the
 * folder the rule settled on (`projectRoot`, integrations/options.ts).
 *
 * Returning rather than throwing is the point: a rule that cannot find a theme
 * has nothing to say, and a linter run over a repository that does not use
 * Rainbow Index must stay silent rather than fail.
 *
 * The project is kept on the process's shelf unless `shelf` names another: the
 * rules never pass one, and a test that asks as a new process would hands in a
 * shelf of its own.
 */
export function getProjectTheme(
	options: ThemeSourceOptions & { readonly cwd: string },
	shelf?: ProjectShelf,
): EditorSession | null {
	// The Node reading every surface without a bundler's resolver reads
	// through (project/node/project.ts), kept as a lint run wants it. `namedBy` is
	// read only beside a name, so it is passed whether or not one was given.
	const reading = nodeReading(
		options.cwd,
		{
			named: options.css,
			namedBy: "the `css` option",
			...KEPT_FOR_LINTING,
		},
		shelf,
	);
	const project = reading.project();
	return getOrCreate(sessions, project, () => sessionAt(project, reading.imports));
}

/**
 * The session for each project read, or null when it has no entry, made the
 * first time a reading of the project asks. A project is kept while nothing it
 * read has changed and read again — a new object — when something has, so the
 * session it keys is rebuilt exactly then, and never checked against a stamp of
 * its own.
 *
 * What the lookup found comes first among its diagnostics
 * (`findingsAbout`) — the candidate the walk passed over (RI-1620), a
 * candidate it could not read (RI-1404) and, in development, a second entry
 * (RI-1619), as `build` says them. The reading's resolver reads the entry's
 * imports, so the session reads what the lookup read, and finds the project's own
 * selectors in the same files.
 */
const sessions = new WeakMap<Project, EditorSession | null>();

/** The session over `project`'s entry, its `@import`s followed through `imports`; null with no entry. */
function sessionAt(project: Project, imports: ProjectReading["imports"]): EditorSession | null {
	const { lookup } = project;
	if (lookup.kind === "stopped" || lookup.entry?.kind !== "read") return null;
	const { sheet } = lookup.entry;
	return createEditorSession({
		css: sheet.text,
		cssPath: sheet.path,
		resolveImport: imports,
		diagnostics: findingsAbout(lookup),
	});
}
