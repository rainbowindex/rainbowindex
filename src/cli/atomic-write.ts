/**
 * How a command writes a file it replaces whole: atomically, through a link,
 * its folders made — staged first, so a command that writes several renames
 * none into place before every one is written.
 */

import { mkdir, realpath } from "node:fs/promises";
import { dirname } from "node:path";
import { commitStaged, discardStaged, stageFile } from "../atomic-file.js";
import { fileStop } from "./file-stop.js";

/** A command's write, staged beside the file it replaces and not yet renamed over it. */
export interface StagedWrite {
	/** Rename it into place: RI-1627 when that fails, with the staged file gone. */
	commit(): Promise<void>;
	/** Drop it, leaving the file as it was. */
	discard(): Promise<void>;
}

/**
 * `content` staged to replace `filePath`: a temp file beside the file, to be
 * renamed over it, so a stopped write never leaves half a file — and a command
 * writing several stages every one before it renames any.
 *
 * A symlink is written through, the way `writeFile` would: the rename replaces
 * the file the link points at, and the link survives. Renaming over the link
 * itself would swap it for a regular file, and whatever else read the linked
 * file — a theme shared across a monorepo's apps — would silently stop seeing
 * the change. A path that does not exist yet is written where it is named, the
 * folders on the way to it made first. A write that fails is RI-1627, naming
 * `filePath`.
 */
export async function stageWrite(filePath: string, content: string): Promise<StagedWrite> {
	try {
		await mkdir(dirname(filePath), { recursive: true });
		const target = await realpath(filePath).catch(() => filePath);
		const staged = await stageFile(target, content);
		return {
			commit: () =>
				commitStaged(staged).catch((err: unknown) => {
					throw fileStop(filePath, err);
				}),
			discard: () => discardStaged(staged),
		};
	} catch (err) {
		throw fileStop(filePath, err);
	}
}

/** Replace a file's content all at once: {@link stageWrite}, committed. */
export async function writeFileAtomic(filePath: string, content: string): Promise<void> {
	await (await stageWrite(filePath, content)).commit();
}
