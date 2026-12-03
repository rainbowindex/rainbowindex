/**
 * A project, read once: its entry, what the entry reached, and everything read
 * to find it — kept until one of those files changes. The PostCSS plugin, the
 * lint rules and `build --watch` ask the same questions of the same files, so
 * the lookup runs once per project, kept with the stamp of everything it read
 * ({@link keptIn}): `rainbowindex.json`, each candidate path, each stylesheet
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
 * that asks (project/read-session.ts).
 *
 * ## How a surface reads one
 *
 * A {@link ProjectReading} is the folder, how an `@import` is followed, and
 * the project held through that: what the integrations take — the PostCSS plugin
 * per pass, the Vite plugin for its compile and its snapshot, the unplugin
 * adapter's snapshot, the lint rules' session — and the commands through
 * `clientTheme` (compile/client-theme.ts). "Which project, read how, held by
 * whom" is decided by which constructor made the reading: {@link nodeReading},
 * the Node lookup and the project kept for it; {@link heldReading}, a resolver of
 * the caller's own — Vite's — and the project its holder keeps. A command that
 * looks for a stylesheet to rewrite rather than compile asks
 * `stylesheetToRewrite` (project/css-files.ts), with no reading.
 */

import { resolve } from "node:path";
import { BoundedMap } from "../memo.js";
import { type DiskReads, entryFilesOnDisk } from "./css-files.js";
import { stampOnDisk } from "./disk.js";
import { type EntryLookup, lookUpEntry } from "./entry-lookup.js";
import { createNodeImportResolver } from "./resolve-import.js";
import type { ImportResolver } from "./resolver.js";
import { type Kept, keptIn, StampLog } from "./stamps.js";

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
	/** How its `@import`s resolve: the caller's reading, or the Node lookup rooted at `root`. */
	readonly imports: ImportResolver;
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

/** Projects read through the Node resolver, by what the caller asked for. */
const kept = new BoundedMap<string, Kept<Project>>(MAX_KEPT_PROJECTS);

/** The project at `cwd` through the Node resolver, kept while nothing it read has changed. */
function openProject(cwd: string, options: ProjectOptions = {}): Project {
	const root = resolve(cwd);
	const stampFolders = options.stampFolders !== false;
	const keepPackageMisses = options.keepPackageMisses === true;
	return keptIn(kept, keyOf(root, options), stampOnDisk, () => {
		const log = new StampLog(stampOnDisk);
		const aliasConfigs = new Set<string>();
		const node = { cwd: root, aliases: options.aliases };
		// Only the entry's lookup stamps: what a stylesheet resolves later (a CSS
		// module's own imports) is that stylesheet's business, not the project's.
		const lookup = createNodeImportResolver(
			{
				...node,
				onAliasConfigs: (files) => {
					for (const file of files) {
						aliasConfigs.add(file);
						log.tried(file);
					}
				},
			},
			log,
		);
		const project = readProject({
			root,
			named: options.named,
			namedBy: options.namedBy,
			lookup,
			own: createNodeImportResolver(node),
			disk: {
				file: (path) => log.tried(path),
				folder: stampFolders ? (path) => log.tried(path) : undefined,
			},
			aliasConfigs,
		});
		return { value: project, stamps: log.stampable || keepPackageMisses ? log.stamps : null };
	}).value;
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
 * for exactly that reading ({@link openProject}) — so two surfaces asking with
 * the same options share one lookup.
 */
export function nodeReading(cwd: string, options: ProjectOptions = {}): ProjectReading {
	return {
		cwd,
		imports: createNodeImportResolver({ cwd, aliases: options.aliases }),
		project: () => openProject(cwd, options),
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
		project: () => (project ??= readProject({ root: resolve(cwd), lookup: imports, own: imports })),
		forget: () => {
			project = undefined;
		},
	};
}

/** Forget every project kept: a test's reset between cases. */
export function forgetProjects(): void {
	kept.clear();
}

/**
 * What a kept project is filed under. `namedBy` keys nothing without a name: the
 * lint rules ask with and without it for one project, and must find one answer.
 */
function keyOf(root: string, options: ProjectOptions): string {
	const named = options.named === undefined ? "" : resolve(root, options.named);
	return [
		root,
		named,
		named === "" ? "" : (options.namedBy ?? ""),
		options.stampFolders !== false,
		options.keepPackageMisses === true,
		options.aliases === undefined ? "" : JSON.stringify(Object.entries(options.aliases)),
	].join("\0");
}

/** What a project is read with. */
interface ProjectSource {
	readonly root: string;
	readonly named?: string;
	readonly namedBy?: string;
	/** How the lookup follows an `@import`. */
	readonly lookup: ImportResolver;
	/** How a stylesheet of the project follows one afterwards. */
	readonly own: ImportResolver;
	/** Hears the lookup's reads, for a read that is kept. */
	readonly disk?: DiskReads;
	/** The alias configs the lookup's resolver has heard of, filled as it reads. */
	readonly aliasConfigs?: ReadonlySet<string>;
}

/** The project read now. */
function readProject({
	root,
	named,
	namedBy,
	lookup,
	own,
	disk,
	aliasConfigs,
}: ProjectSource): Project {
	// Read whole, its findings too: the stamps are taken once the project is read.
	const lookedUp = lookUpEntry({
		root,
		resolve: lookup,
		files: entryFilesOnDisk(disk),
		named,
		namedBy,
	});
	return {
		root,
		imports: own,
		lookup: lookedUp,
		aliasConfigs: [...(aliasConfigs ?? [])],
	};
}
