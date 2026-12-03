/**
 * Replacing a file's content all at once: a temp file beside it, renamed over
 * it, so a stopped write never leaves half a file. Beside it because a rename
 * across filesystems fails. Node-only, so it lives apart from `io.ts`, which the
 * browser bundle reaches through the scanner.
 */

import { randomUUID } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { errorCode, errorMessage } from "./io.js";
import { consoleLine, devWarn } from "./runtime.js";

function isIgnorableCleanupError(err: unknown): boolean {
	const code = errorCode(err);
	return code === "ENOENT" || code === "EPERM";
}

/**
 * `path` holding `content`, or the write's own error with the temp file gone.
 * The folder has to be there, and a symlink at `path` is replaced, not followed.
 */
export async function replaceFile(path: string, content: string): Promise<void> {
	const tmp = join(dirname(path), `.ri-tmp-${process.pid}-${randomUUID()}`);
	try {
		await writeFile(tmp, content);
		await rename(tmp, path);
	} catch (err) {
		await unlink(tmp).catch((cleanupErr: unknown) => {
			if (!isIgnorableCleanupError(cleanupErr)) {
				devWarn(
					consoleLine("RI-DEV", `Failed to remove temp file "${tmp}": ${errorMessage(cleanupErr)}`),
				);
			}
		});
		throw err;
	}
}
