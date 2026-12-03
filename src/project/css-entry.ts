import { compareCodeUnits } from "../text.js";

/**
 * Where a project's CSS entry is looked for, in order, before anything walks
 * the tree: one list for every command, the lint rules, the Vite `init` and
 * editor tooling (docs/cli.md#css-input-auto-detection). Pure data. Which of
 * the candidates that reach a theme is the entry is a question about the set
 * (project/choose-entry.ts) — a partial on an earlier path would answer for its
 * assembler — so a host runs the lookup rather than this list. One list, not
 * one per framework: a candidate counts only when what it reaches makes it an
 * entry. The walk past it ({@link walkStylesheets}) lives here too, over whatever
 * lists a folder.
 */
export const CSS_ENTRY_CANDIDATES: readonly string[] = Object.freeze([
	"src/index.css",
	"src/style.css",
	"src/styles.css",
	"src/app.css",
	"src/global.css",
	"index.css",
	"style.css",
	"styles.css",
	"app.css",
	"global.css",
	// Where the frameworks' templates put it, appended so a project that already
	// resolved keeps its entry: create-next-app (both routers, with and without
	// src), React Router, Astro, Laravel's React kit, Nuxt.
	"app/globals.css",
	"src/app/globals.css",
	"app/app.css",
	"styles/globals.css",
	"src/styles/globals.css",
	"src/styles/global.css",
	"resources/css/app.css",
	"src/globals.css",
	"app/tailwind.css",
	"app/styles/app.css",
	"src/styles/app.css",
	"assets/css/main.css",
	"app/assets/css/main.css",
]);

/** A stylesheet, by file name or module id. `.module.css` is one too. */
export const CSS_FILE_RE = /\.css$/;

/** A CSS module, `Button.module.css`: it consumes a theme, never declares one, so the walk skips it. */
const CSS_MODULE_RE = /\.module\.css$/;

/**
 * The folder dependencies are installed in: one the walks of a project's own
 * files leave out ({@link UNWALKED_FOLDERS}), and the only one a scan's
 * dependency pass reads (scanner/sources.ts).
 */
export const DEPENDENCY_FOLDER = "node_modules";

/**
 * Folders no walk of a project's own files enters: dependencies, build output,
 * coverage, files a server hands out as they are; hidden folders go by their
 * leading dot. One list for the entry walk, the scanner's `DEFAULT_EXCLUDES`
 * and the `--watch` filter. Those two skip them at the root only — `src/**`
 * names `src/admin/build/` as surely as any folder — where the entry walk skips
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
 * Folders only the entry walk leaves out (`out`, `static`, Laravel's `vendor`
 * and `storage`): never the entry's, but the source scan reads them, since
 * templates and compiled Blade views there use classes the build compiles.
 */
const NO_ENTRY_FOLDERS: ReadonlySet<string> = new Set(["out", "static", "vendor", "storage"]);

/** Whether a walk of a project's stylesheets enters a folder of this name. */
function walksInto(folder: string): boolean {
	return !folder.startsWith(".") && !UNWALKED_FOLDERS.has(folder) && !NO_ENTRY_FOLDERS.has(folder);
}

/**
 * The last-resort walk's bounds: six folders (a monorepo's
 * `apps/web/src/app/styles/theme.css` is five) and two hundred files, CSS
 * modules left out so a folder of them cannot spend the budget.
 */
export const CSS_ENTRY_WALK: Readonly<{ maxDepth: number; limit: number }> = Object.freeze({
	maxDepth: 6,
	limit: 200,
});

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

/** What the last-resort walk tests, in order: within {@link CSS_ENTRY_WALK}, no CSS modules. */
export function* entryWalkThrough(
	root: string,
	listFolder: FolderLister,
): Generator<string, void, undefined> {
	let left = CSS_ENTRY_WALK.limit;
	for (const path of walkStylesheets(root, listFolder, CSS_ENTRY_WALK.maxDepth)) {
		if (CSS_MODULE_RE.test(path)) continue;
		yield path;
		if (--left <= 0) return;
	}
}

/**
 * The folders a list of files makes, read the first time one is asked for, so a
 * host's own file search is a {@link FolderLister} too. Paths may use `/` or `\\`,
 * must be under `root` to count, and come back as given.
 */
export function listedFolders(root: string, list: () => Iterable<string>): FolderLister {
	let folders: ReadonlyMap<string, readonly FolderEntry[]> | undefined;
	return (folder) => {
		folders ??= foldersOf(root, list());
		return folders.get(folder) ?? [];
	};
}

/** Each folder of a list of files, keyed as the walk asks for it: `root`, then `/`-joined. */
function foldersOf(root: string, files: Iterable<string>): Map<string, FolderEntry[]> {
	const base = root.replace(/[\\/]+$/, "");
	const folders = new Map<string, FolderEntry[]>([[root, []]]);
	for (const path of files) {
		if (!path.startsWith(base) || !/^[\\/]/.test(path.slice(base.length))) continue;
		const names = path
			.slice(base.length)
			.split(/[\\/]+/)
			.filter((name) => name !== "");
		const name = names.pop();
		if (name === undefined) continue;
		let folder = root;
		for (const below of names) {
			const at = `${folder}/${below}`;
			if (!folders.has(at)) {
				folders.get(folder)?.push({ name: below, path: at, folder: true });
				folders.set(at, []);
			}
			folder = at;
		}
		folders.get(folder)?.push({ name, path, folder: false });
	}
	return folders;
}
