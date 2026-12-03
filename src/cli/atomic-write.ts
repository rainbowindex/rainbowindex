import { mkdir, realpath } from "node:fs/promises";
import { dirname } from "node:path";
import { replaceFile } from "../atomic-file.js";
import { fileStop } from "./file-stop.js";

/** The folders on the way to `filePath`, made — or RI-1627 when one cannot be. */
export async function folderFor(filePath: string): Promise<void> {
	try {
		await mkdir(dirname(filePath), { recursive: true });
	} catch (err) {
		throw fileStop(filePath, err);
	}
}

/**
 * Replace a file's content all at once: a temp file beside it, renamed over it,
 * so a stopped write never leaves half a file.
 *
 * A symlink is written through, the way `writeFile` would: the rename replaces
 * the file the link points at, and the link survives. Renaming over the link
 * itself would swap it for a regular file, and whatever else read the linked
 * file — a theme shared across a monorepo's apps — would silently stop seeing
 * the change. A path that does not exist yet is written where it is named; its
 * folder has to be there ({@link folderFor}). A write that fails is RI-1627.
 */
export async function writeFileAtomic(filePath: string, content: string): Promise<void> {
	const target = await realpath(filePath).catch(() => filePath);
	try {
		await replaceFile(target, content);
	} catch (err) {
		throw fileStop(filePath, err);
	}
}
