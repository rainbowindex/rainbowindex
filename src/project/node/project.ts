/**
 * A project, read once: its entry, what the entry reached, and everything read
 * to find it — kept until one of those files changes. The PostCSS plugin, the
 * lint rules and `build --watch` ask the same questions of the same files, so
 * the lookup runs once per project, kept with the stamp of everything it read
 * (`kept`): `rainbowindex.json`, each candidate path, each stylesheet
 * and every file its `@import`s tried — there or not — each alias config, and
 * each folder the walk listed. The project is read whole before it is kept
 * (`lookUpEntry`), so a kept project answers what reading it again would, and
 * reads nothing more.
 *
 * Never kept: an answer resting on a package lookup that found nothing, which
 * no stamp sees change (unless {@link ProjectOptions.keepPackageMisses}); a
 * project read through a caller's own resolver, whose lifetime only its owner
 * knows (the Vite plugin rereads per CSS hot update); and what a non-entry
 * stylesheet reaches, which is its compile's, read in the session of the pass
 * that asks.
 *
 * ## How a surface reads one
 *
 * A {@link ProjectReading} is the folder, how an `@import` is followed, and
 * the project held through that. "Which project, read how, held by whom" is
 * decided by which constructor made the reading: {@link nodeReading}, the Node
 * lookup and the project kept for it, under every option it was asked with
 * ({@link openProject}); {@link heldReading}, a resolver of the caller's own and
 * the project its holder keeps.
 */

import { resolve } from "node:path";
import { BoundedMap } from "../../memo.js";
import { lookUpEntryOn } from "../compiler-entry.js";
import type { EntryLookup } from "../entry-lookup.js";
import type { ImportResolver } from "../resolver.js";
import { type Kept, kept, type ReadLog } from "../stamps.js";
import { entryFilesOnDisk } from "./css-files.js";
import { stampOnDisk } from "./disk.js";
import { createNodeImportResolver } from "./resolve-import.js";

export interface ProjectOptions {
	/** Aliases given in code, absolute — the PostCSS plugin's option. */
	readonly aliases?: Readonly<Record<string, string>>;
	/** The entry a caller names, relative to the project or absolute: a `--css` flag, the lint rules' `css` option. */
	readonly named?: string;
	/** Who named it, for RI-1605 — left out for a flag. */
	readonly namedBy?: string;
	/**
	 * Stamp the folders the walk listed, so a new stylesheet there is seen at
	 * once; unless `false`. Candidate paths are stamped either way.
	 */
	readonly stampFolders?: boolean;
	/** Keep an answer resting on a package lookup that found nothing; only when `true`. */
	readonly keepPackageMisses?: boolean;
}

/** For the lint rules: one process over unchanging files, where rereading costs more than it finds. */
export const KEPT_FOR_LINTING = {
	stampFolders: false,
	keepPackageMisses: true,
} as const satisfies ProjectOptions;

export interface Project {
	/** The folder the project was looked up in. */
	readonly root: string;
	/**
	 * What the entry lookup found, read whole with the project, so a kept
	 * project's stamps cover everything it read: the stop (RI-1613, RI-1605), or
	 * the entry as read with what a caller reports (`found`).
	 */
	readonly lookup: EntryLookup;
	/** The alias configs read, and nearer places probed: what a watcher adds. */
	readonly aliasConfigs: readonly string[];
}

/**
 * What a result read from `project` rests on: the stylesheets it read
 * (`stylesheets`, the entry among them where there is one), and the config
 * files the project's aliases were read through or looked for. Every surface
 * registers exactly this — the CLI's watcher, the client theme a bundler
 * watches, the PostCSS plugin's dependency messages — so remapping an alias
 * reaches each the way a token edit does.
 */
export function restsOn(
	project: Pick<Project, "aliasConfigs">,
	stylesheets: Iterable<string>,
): string[] {
	return [...new Set([...stylesheets, ...project.aliasConfigs])];
}

/** A monorepo's worth of apps; past it the shelf is emptied and each is read again when asked. */
const MAX_KEPT_PROJECTS = 8;

/**
 * Projects read through the Node resolver, by the options they were read with,
 * settled: what one process keeps between the questions its surfaces ask. Its
 * lifetime is its holder's, so a shelf is a value rather than module state —
 * the surfaces of a process share {@link DEFAULT_SHELF}, and a test that means
 * "what a new process would read" asks through a shelf of its own
 * ({@link createProjectShelf}) instead of emptying the one every other reading
 * shares.
 */
export type ProjectShelf = BoundedMap<string, Kept<Project>>;

/** An empty shelf, bounded at {@link MAX_KEPT_PROJECTS}: a process's worth of kept projects. */
export function createProjectShelf(): ProjectShelf {
	return new BoundedMap(MAX_KEPT_PROJECTS);
}

/**
 * The shelf every {@link nodeReading} keeps its project on unless it is handed
 * another: one per process, so the PostCSS plugin, the lint rules and
 * `build --watch` asking with the same options share one lookup.
 */
const DEFAULT_SHELF = createProjectShelf();

/** The project at `cwd` through the Node resolver, kept on `shelf` while nothing it read has changed. */
function openProject(cwd: string, options: ProjectOptions, shelf: ProjectShelf): Project {
	const root = resolve(cwd);
	const { named, namedBy, aliases, stampFolders = true, keepPackageMisses = false } = options;
	const compute = (log: ReadLog): Project => {
		const aliasConfigs = new Set<string>();
		// Only the entry's lookup stamps: what a stylesheet resolves later (a CSS
		// module's own imports) is that stylesheet's business, not the project's.
		const imports = createNodeImportResolver(
			{
				cwd: root,
				aliases,
				onAliasConfigs: (files) => {
					for (const file of files) aliasConfigs.add(file);
				},
			},
			log,
		);
		const files = entryFilesOnDisk({ files: log, folders: stampFolders ? log : undefined });
		const lookup = lookUpEntryOn({ root, resolve: imports, files, named, namedBy });
		return { root, lookup, aliasConfigs: [...aliasConfigs] };
	};
	// Every option, defaults taken, so two readings that differ in any never share
	// one project. `namedBy` counts only beside a name: the lint rules ask with and
	// without it for one project.
	const key = JSON.stringify({
		root,
		entry: named === undefined ? null : [resolve(root, named), namedBy],
		stampFolders,
		keepPackageMisses,
		aliases: aliases === undefined ? null : Object.entries(aliases),
	});
	return kept(shelf, key, stampOnDisk, compute, { keepUnstampable: keepPackageMisses }).value;
}

/** How a surface reads a project: see "How a surface reads one" above. */
export interface ProjectReading {
	/** The folder the project is looked up in, and the one a build scans from. */
	readonly cwd: string;
	/** How it follows an `@import`: the file, or why there is none (resolver.ts). */
	readonly imports: ImportResolver;
	/** The project as this reading holds it now — read again by its holder when a file it rests on changed. */
	project(): Project;
}

/**
 * The project at `cwd` read through the Node resolver: `aliases`, absolute,
 * tried before the ones the project declares in files, and the project kept
 * for exactly that reading ({@link openProject}) on `shelf` — so two surfaces
 * asking with the same options of one shelf share one lookup. Every surface
 * reads through the process's shelf; another is a caller's that owns what it
 * keeps.
 */
export function nodeReading(
	cwd: string,
	options: ProjectOptions = {},
	shelf: ProjectShelf = DEFAULT_SHELF,
): ProjectReading {
	return {
		cwd,
		imports: createNodeImportResolver({ cwd, aliases: options.aliases }),
		project: () => openProject(cwd, options, shelf),
	};
}

/** A reading whose holder keeps the project, and says when to read it again. */
export interface HeldReading extends ProjectReading {
	/** Drop the project read, so the next question reads it again. */
	forget(): void;
}

/**
 * The project at `cwd` read through `imports`, a resolver of the caller's own:
 * read the first time it is asked for and kept until {@link HeldReading.forget},
 * since only the resolver's owner knows when what it resolves has changed.
 */
export function heldReading(cwd: string, imports: ImportResolver): HeldReading {
	let project: Project | undefined;
	return {
		cwd,
		imports,
		project() {
			const root = resolve(cwd);
			project ??= {
				root,
				lookup: lookUpEntryOn({ root, resolve: imports, files: entryFilesOnDisk() }),
				aliasConfigs: [],
			};
			return project;
		},
		forget: () => {
			project = undefined;
		},
	};
}
