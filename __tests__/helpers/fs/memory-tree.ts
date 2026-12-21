/**
 * A project's files held in memory, answering every IO-free file interface the
 * engine reads a host through.
 *
 * The editor host and the lint rules hand `project/` their files rather than a
 * disk: an `ImportResolver` for `@import`s, `EntryLookupFiles` for the entry
 * lookup, a `FolderLister` for the stylesheet walk, `AliasFileReads` for the
 * alias layers. The suites over those each wrote a double of their own, one per
 * interface, and each read the contract its own way — a missing file as
 * `undefined` or `null`, a relative import by `join` or by slicing, a listing
 * in one order or another — so a change to the contract was absorbed
 * differently by each. Here it is read once; a suite keeps only its own policy
 * (a file that cannot be read, a listing order). Every call is logged — each
 * read, listing, folder listed and import asked — so a suite that counts what
 * a host was asked reads the log rather than wrapping the tree.
 *
 * Paths are absolute and `/`-separated, as a host spells them.
 */

import { posix } from "node:path";
import type { FolderEntry } from "../../../src/project/folders.js";
import type { EntryLookupFiles } from "../../../src/project/host-files.js";
import type { AliasFileReads } from "../../../src/project/path-aliases.js";
import type { ImportResolution, ImportResolver } from "../../../src/project/resolver.js";

/** What a tree is besides its files. */
export interface MemoryTreeOptions {
	/**
	 * The project root: where a bare `@import` specifier is looked for, under
	 * `node_modules`, where a `/`-rooted one is read from, and where an import
	 * from no file resolves. `/` by default.
	 */
	readonly root?: string;
	/** Paths whose read throws, as a file the host cannot open does. */
	readonly unreadable?: readonly string[];
}

/** One `@import` a tree was asked to resolve: what it names, and the stylesheet naming it. */
export interface ResolveAsk {
	readonly specifier: string;
	readonly from: string | undefined;
}

/** The tree, as each interface takes it, with every call logged. */
export interface MemoryTree extends Required<Pick<EntryLookupFiles, "readText" | "list">> {
	/** The same reader, under the name `AliasFileReads` asks for. */
	readonly readFile: AliasFileReads["readFile"];
	/** A file's mtime: 1 when written by the tree, one more on each {@link write}; none when absent. */
	readonly stamp: NonNullable<AliasFileReads["stamp"]>;
	/** What a folder holds, derived from the paths below it: a `FolderLister`. */
	readonly listFolder: (folder: string) => FolderEntry[];
	/**
	 * `@import`s resolved in the tree, an `ImportResolver`: a relative specifier
	 * from its importer's folder (the root's, from no importer), a `/`-rooted one
	 * from the root, as Vite reads it, and a bare one under the root's
	 * `node_modules`; one that names no file in the tree is `null`.
	 */
	readonly resolve: (...args: Parameters<ImportResolver>) => ImportResolution | null;
	/** Write (or overwrite) a file, bumping its stamp. */
	write(path: string, text: string): void;
	/**
	 * The tree as a host with open documents hands it over, `EntryLookupFiles`
	 * read and listed whole: `readText` and `list`, and no `listFolder` for the
	 * lookup to walk a folder at a time.
	 */
	readonly hostFiles: EntryLookupFiles;
	/** Every path read, through `readText` or `readFile`, in order, repeats kept. */
	readonly reads: string[];
	/** How many times `list` was asked. */
	listed(): number;
	/** Every folder `listFolder` was asked for, in order, repeats kept. */
	readonly folders: string[];
	/** Every import `resolve` was asked for, in order, repeats kept, whether it named a file or not. */
	readonly asked: ResolveAsk[];
}

/** `files` (absolute path → text) as a {@link MemoryTree}. */
export function memoryTree(
	files: Readonly<Record<string, string>>,
	{ root = "/", unreadable = [] }: MemoryTreeOptions = {},
): MemoryTree {
	const text = new Map(Object.entries(files));
	const stamps = new Map([...text.keys()].map((path) => [path, 1]));
	const locked = new Set(unreadable);
	const reads: string[] = [];
	const folders: string[] = [];
	const asked: ResolveAsk[] = [];
	let lists = 0;

	const readText = (path: string): string | undefined => {
		reads.push(path);
		if (locked.has(path)) throw new Error(`EACCES: permission denied, open '${path}'`);
		return text.get(path);
	};
	const inside = (folder: string) => (folder.endsWith("/") ? folder : `${folder}/`);
	const list = (from: string): string[] => {
		lists++;
		return [...text.keys()].filter(
			(path) => path.startsWith(inside(from)) && path.endsWith(".css"),
		);
	};

	return {
		readText,
		readFile: readText,
		stamp: (path) => stamps.get(path),
		list,
		hostFiles: { readText, list },
		listFolder: (folder) => {
			folders.push(folder);
			const prefix = inside(folder);
			const entries = new Map<string, FolderEntry>();
			for (const path of text.keys()) {
				if (!path.startsWith(prefix)) continue;
				const [name, ...rest] = path.slice(prefix.length).split("/");
				const isFolder = rest.length > 0;
				entries.set(name, { name, path: `${prefix}${name}`, folder: isFolder });
			}
			return [...entries.values()];
		},
		resolve: (specifier, from): ImportResolution | null => {
			asked.push({ specifier, from });
			const path = specifier.startsWith(".")
				? posix.join(from === undefined ? root : posix.dirname(from), specifier)
				: specifier.startsWith("/")
					? posix.join(root, specifier)
					: posix.join(root, "node_modules", specifier);
			const content = text.get(path);
			return content === undefined ? null : { path, content };
		},
		write(path, content) {
			text.set(path, content);
			stamps.set(path, (stamps.get(path) ?? 0) + 1);
		},
		reads,
		listed: () => lists,
		folders,
		asked,
	};
}
