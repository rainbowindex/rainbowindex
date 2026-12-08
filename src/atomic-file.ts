/**
 * Replacing a file's content all at once: a temp file beside it, renamed over
 * it, so a stopped write never leaves half a file. Beside it because a rename
 * across filesystems fails. Node-only, so it lives apart from `io.ts`, which
 * holds no `node:` import.
 *
 * The two steps can be taken apart — {@link stageFile} writes the temp file,
 * {@link commitStaged} renames it into place — for a writer of several files
 * that stages every one before it renames any, so a write that fails leaves
 * each file as it was. A staged file that will not be committed is
 * {@link discardStaged}. Whichever step fails takes its temp file with it.
 */

import { randomUUID } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { errorCode, errorMessage } from "./io.js";
import { consoleLine, devWarn } from "./runtime.js";

/** A file's new content, written beside it and not yet renamed over it. */
export interface StagedFile {
	/** The file it replaces. */
	readonly path: string;
	/** The temp file beside it that holds the new content. */
	readonly tmp: string;
}

function isIgnorableCleanupError(err: unknown): boolean {
	const code = errorCode(err);
	return code === "ENOENT" || code === "EPERM";
}

/** `staged`'s temp file removed; a removal that fails for another reason than its being gone is warned about, not thrown. */
export async function discardStaged(staged: StagedFile): Promise<void> {
	await unlink(staged.tmp).catch((cleanupErr: unknown) => {
		if (!isIgnorableCleanupError(cleanupErr)) {
			devWarn(
				consoleLine(
					"RI-DEV",
					`Failed to remove temp file "${staged.tmp}": ${errorMessage(cleanupErr)}`,
				),
			);
		}
	});
}

/**
 * `content` written to a temp file beside `path`, to be renamed over it by
 * {@link commitStaged}; the write's own error, with the temp file gone, when it
 * fails. The folder has to be there.
 */
export async function stageFile(path: string, content: string): Promise<StagedFile> {
	const staged: StagedFile = {
		path,
		tmp: join(dirname(path), `.ri-tmp-${process.pid}-${randomUUID()}`),
	};
	try {
		await writeFile(staged.tmp, content);
	} catch (err) {
		await discardStaged(staged);
		throw err;
	}
	return staged;
}

/**
 * `staged` renamed over the file it replaces; the rename's own error, with the
 * temp file gone, when it fails. A symlink at the path is replaced, not
 * followed.
 */
export async function commitStaged(staged: StagedFile): Promise<void> {
	try {
		await rename(staged.tmp, staged.path);
	} catch (err) {
		await discardStaged(staged);
		throw err;
	}
}

/**
 * `path` holding `content`, or the write's own error with the temp file gone.
 * The folder has to be there, and a symlink at `path` is replaced, not followed.
 */
export async function replaceFile(path: string, content: string): Promise<void> {
	await commitStaged(await stageFile(path, content));
}
