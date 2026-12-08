/**
 * Where the entry lookup reads a project's stylesheets: the candidate paths, in
 * order, before anything walks the tree, and the bounded walk past them. One
 * list for every surface (docs/cli.md#css-input-auto-detection), not one per
 * framework: a candidate counts only when what it reaches makes it an entry,
 * and which of the candidates that reach a theme is the entry is a question
 * about the set, so a host runs the lookup rather than this list. A host's own
 * list of files is read as folders here too. IO-free.
 */

import { slashes } from "../paths.js";
import { type FolderEntry, type FolderLister, walkStylesheets } from "./folders.js";

/** The candidate paths, in the order the lookup reads them. */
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

/** A CSS module, `Button.module.css`: it consumes a theme, never declares one, so the walk skips it. */
const CSS_MODULE_RE = /\.module\.css$/;

/**
 * The last-resort walk's bounds: six folders (a monorepo's
 * `apps/web/src/app/styles/theme.css` is five) and two hundred files, CSS
 * modules left out so a folder of them cannot spend the budget.
 */
export const CSS_ENTRY_WALK: Readonly<{ maxDepth: number; limit: number }> = Object.freeze({
	maxDepth: 6,
	limit: 200,
});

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
 * host's own file search is a folder lister too. Paths may use `/` or `\\`,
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
	const base = slashes(root).replace(/\/+$/, "");
	const folders = new Map<string, FolderEntry[]>([[root, []]]);
	for (const path of files) {
		const text = slashes(path);
		if (!text.startsWith(base) || text[base.length] !== "/") continue;
		const names = text
			.slice(base.length)
			.split("/")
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
