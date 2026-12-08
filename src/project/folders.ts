/**
 * A project's folders as every walk of its own files reads them: which folder
 * holds its dependencies, which folders no walk of its own files enters, what
 * a stylesheet is by name, and the walk of its stylesheets over whatever lists
 * a folder. IO-free: the caller lists the folders.
 */

import { compareCodeUnits } from "../text.js";

/** A stylesheet, by file name or module id. `.module.css` is one too. */
export const CSS_FILE_RE = /\.css$/;

/**
 * The folder dependencies are installed in: one the walks of a project's own
 * files leave out ({@link UNWALKED_FOLDERS}), and the only one a scan's
 * dependency pass reads.
 */
export const DEPENDENCY_FOLDER = "node_modules";

/**
 * Folders no walk of a project's own files enters: dependencies, build output,
 * coverage, files a server hands out as they are; hidden folders go by their
 * leading dot. One list for the stylesheet walk, the source scan's excludes and
 * the `--watch` filter. Those two skip them at the root only — `src/**` names
 * `src/admin/build/` as surely as any folder — where the stylesheet walk skips
 * them at any depth, since the entry is never in one.
 */
export const UNWALKED_FOLDERS: ReadonlySet<string> = new Set([
	DEPENDENCY_FOLDER,
	"dist",
	"build",
	"coverage",
	"public",
]);

/**
 * Folders only the stylesheet walk leaves out (`out`, `static`, Laravel's
 * `vendor` and `storage`): never the entry's, but the source scan reads them,
 * since templates and compiled Blade views there use classes the build
 * compiles.
 */
const NO_ENTRY_FOLDERS: ReadonlySet<string> = new Set(["out", "static", "vendor", "storage"]);

/** Whether a walk of a project's stylesheets enters a folder of this name. */
function walksInto(folder: string): boolean {
	return !folder.startsWith(".") && !UNWALKED_FOLDERS.has(folder) && !NO_ENTRY_FOLDERS.has(folder);
}

/** One entry of a folder, as a walk reads it. */
export interface FolderEntry {
	/** Its name in the folder: what the walk orders by, and tests. */
	readonly name: string;
	/** Its path: what the walk yields a stylesheet as, and lists a folder by. */
	readonly path: string;
	/** A folder to enter, else a file; a symbolic link is left out, so a cycle cannot loop. */
	readonly folder: boolean;
}

/** What a folder holds, in any order; nothing for an unreadable one, which the lister reports. */
export type FolderLister = (folder: string) => Iterable<FolderEntry>;

/**
 * Every stylesheet under `root`, nearest first: each folder's in name order,
 * then the folders one level down ({@link walksInto}). Names compare by code
 * point a segment at a time, so `app/x.css` precedes `app-shell/x.css` on every
 * machine. Lazy, so a caller stopping early lists nothing below; synchronous,
 * as the lookup is.
 */
export function* walkStylesheets(
	root: string,
	listFolder: FolderLister,
	maxDepth = Number.POSITIVE_INFINITY,
): Generator<string, void, undefined> {
	let level = [root];
	for (let depth = 0; depth <= maxDepth && level.length > 0; depth++) {
		const next: string[] = [];
		for (const folder of level) {
			const entries = [...listFolder(folder)].sort((a, b) => compareCodeUnits(a.name, b.name));
			for (const entry of entries) {
				if (entry.folder) {
					if (walksInto(entry.name)) next.push(entry.path);
				} else if (CSS_FILE_RE.test(entry.name)) {
					yield entry.path;
				}
			}
		}
		level = next;
	}
}
