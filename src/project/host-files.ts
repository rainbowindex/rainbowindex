/**
 * A host's files where the entry lookup meets them: the one contract the lookup
 * reads them by ({@link HostFiles}), which the disk keeps as it is, and the one
 * adapter ({@link fromLooseHost}) that takes the looser shape an editor host
 * hands over — reads that may answer `undefined` or throw, members left out, a
 * list of files in place of a folder at a time — and makes it that contract,
 * once, where the host enters.
 */

import { listedFolders } from "./css-entry.js";
import { type FileMiss, type FileRead, readOrMiss } from "./file-miss.js";
import type { FolderLister } from "./folders.js";

/** What a host's `readText` answers: the text, why there is none, or `undefined` for nothing there. */
export type SheetText = FileRead | undefined;

/**
 * How the lookup reads a host's files: synchronously, because a lint rule asks
 * once per file it lints and cannot wait, and the host already holds its files.
 */
export interface EntryLookupFiles {
	/**
	 * The text, or why there is none ({@link FileMiss}): `undefined` reads as
	 * nothing there, and a throw as a file that cannot be read.
	 */
	readonly readText: (path: string) => SheetText;
	/** `rainbowindex.json`'s text, whole whatever its size; `readText` when left out. */
	readonly readConfig?: (path: string) => string | undefined;
	/**
	 * Every stylesheet under `root`, spelled from `root`, asked only when the
	 * candidate paths do not settle the entry; the lookup keeps what the walk on
	 * disk would test, in its order.
	 */
	readonly list: (root: string) => Iterable<string>;
	/** Whether a name can point at `path`; `readText` answering when left out. */
	readonly isFile?: (path: string) => boolean;
	/** The one spelling paths are compared by, asked only of a file that is there. */
	readonly identity?: (path: string) => string;
}

/**
 * A host's files read a folder at a time, as the disk is: the walk lists only
 * the folders it enters and stops at its budget, so a large tree is not read
 * past the files it tests.
 */
export interface FolderReadingFiles extends Omit<EntryLookupFiles, "list"> {
	readonly listFolder: FolderLister;
}

/**
 * A host's files as the lookup reads them: each read answers the text or why
 * there is none ({@link FileMiss}) — never `undefined`, never a throw — every
 * file that is there has its one spelling, and a folder is listed one at a time.
 */
export interface HostFiles {
	/** A stylesheet's text, or why there is none. */
	readonly readText: (path: string) => FileRead;
	/** `rainbowindex.json`'s text, whole whatever its size, or why there is none. */
	readonly readConfig: (path: string) => FileRead;
	/** Whether a name can point at `path`; the lookup's own read of it answering when left out. */
	readonly isFile?: (path: string) => boolean;
	/** The one spelling paths are compared by, asked only of a file that is there. */
	readonly identity: (path: string) => string;
	/** What a folder holds. */
	readonly listFolder: FolderLister;
}

/**
 * A loose host's files as the lookup reads them: its `undefined` and throw
 * read as a miss (`readOrMiss`), `readText` reading `rainbowindex.json` where
 * no `readConfig` is given, a path its own spelling where no `identity` is, and
 * a list of files read as folders under `root` — asked only when the walk
 * first needs it.
 */
export function fromLooseHost(
	root: string,
	files: EntryLookupFiles | FolderReadingFiles,
): HostFiles {
	return {
		readText: (path) => readOrMiss((at) => files.readText(at), path),
		readConfig: (path) =>
			readOrMiss(
				(at) => (files.readConfig === undefined ? files.readText(at) : files.readConfig(at)),
				path,
			),
		isFile: files.isFile,
		identity: files.identity ?? ((path: string) => path),
		listFolder:
			"listFolder" in files ? files.listFolder : listedFolders(root, () => files.list(root)),
	};
}
