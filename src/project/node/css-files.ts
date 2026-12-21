/**
 * The stylesheets a project keeps on disk, for the callers no bundler hands
 * them to: the disk as the stylesheet walk and the entry lookup read it. Each
 * surface reports what the lookup found (`AnsweredLookup.found`) where the
 * surface reports everything else; a folder the lookup's walk could not list is
 * RI-1601 on the dev console, since nothing has a sink yet where a lookup runs.
 */

import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { diagnostic } from "../../diagnostics.js";
import { errorCode, errorMessage } from "../../io.js";
import { DEV_CONSOLE, type Report, type ReportOf, replay } from "../../report.js";
import { lookUpAcceptedOn } from "../accepted-entry.js";
import { answered } from "../entry-lookup.js";
import { readOrMiss } from "../file-miss.js";
import { type FolderEntry, walkStylesheets } from "../folders.js";
import type { HostFiles } from "../host-files.js";
import type { ReadLog } from "../stamps.js";
import { isFileOnDisk, readStylesheetFile, readTextFile } from "./disk.js";
import { canonicalPath } from "./file-identity.js";

/** Why a folder can be unreadable with nothing wrong: it went away, or it is not ours to read. */
const QUIET_READ_ERRORS: ReadonlySet<string | undefined> = new Set([
	"ENOENT",
	"ENOTDIR",
	"EACCES",
	"EPERM",
]);

/**
 * Every `.css` file under `root`, nearest first (`walkStylesheets`), over the
 * disk read a folder at a time, so a caller that stops at the first file it
 * wants never reads the folders below it. A folder that could not be read is
 * reported to `report`.
 */
export function stylesheetsOnDisk(
	root: string,
	report: ReportOf<"RI-1601">,
): Generator<string, void, undefined> {
	return walkStylesheets(root, (folder) => folderOnDisk(folder, report));
}

/**
 * A folder's entries on disk, or none when it cannot be read. A symlink's
 * entry answers neither `isDirectory()` nor `isFile()`, so it is left out and a
 * link cycle cannot loop the walk. A folder that vanished or is not ours to read
 * is skipped in silence; any other failure is RI-1601, because it means some
 * stylesheet may have been missed for a reason worth fixing.
 */
function folderOnDisk(folder: string, report: ReportOf<"RI-1601">): FolderEntry[] {
	try {
		return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
			entry.isDirectory() || entry.isFile()
				? [{ name: entry.name, path: join(folder, entry.name), folder: entry.isDirectory() }]
				: [],
		);
	} catch (err) {
		if (!QUIET_READ_ERRORS.has(errorCode(err))) {
			report.report(
				diagnostic("RI-1601", `Failed to scan CSS files in "${folder}": ${errorMessage(err)}`),
			);
		}
		return [];
	}
}

/**
 * Where a caller that keeps the lookup's answer stamps it: every file the
 * lookup read or looked for, and — when it wants to see a stylesheet appear
 * where the walk found none — every folder the walk listed.
 */
export interface DiskReads {
	readonly files: Pick<ReadLog, "tried">;
	readonly folders?: Pick<ReadLog, "tried">;
}

/**
 * The disk, as the entry lookup reads a host's files ({@link HostFiles}): the
 * text, or why there is none to read, as the disk probes found it — which the
 * lookup keeps with its answer, so the entry is never read a second time to
 * learn it. A path that holds something that cannot be read — a folder, a file
 * without permission — is listed as RI-1404, because it may hide the entry.
 * `rainbowindex.json` is read as it is, whatever its size, a failed read its
 * miss; a stylesheet loses its BOM. A folder the walk could not read is RI-1601
 * on the dev console.
 */
export function entryFilesOnDisk(reads?: DiskReads): HostFiles {
	return {
		readText(path) {
			reads?.files.tried(path);
			return readStylesheetFile(path);
		},
		readConfig(path) {
			reads?.files.tried(path);
			return readOrMiss(readTextFile, path);
		},
		isFile(path) {
			reads?.files.tried(path);
			return isFileOnDisk(path);
		},
		listFolder(folder) {
			reads?.folders?.tried(folder);
			return folderOnDisk(folder, DEV_CONSOLE);
		},
		// The one spelling, taken of a file that is there: a candidate under a
		// symlinked folder, or reached through a `cwd` spelled a second way, is
		// otherwise a file the entry's own imports cannot recognise
		// (project/node/file-identity.ts).
		identity: canonicalPath,
	};
}

/**
 * The stylesheet a command rewrites rather than compiles — `migrate`'s Tailwind
 * entry, the stylesheet `init` writes a preset into — looked up on disk, whole,
 * each time it is asked (`lookUpAcceptedOn`): the stylesheet, else
 * `null`, and RI-1613 or RI-1605 thrown where a command stops. What else the
 * lookup found is reported to `report`, the command's own. Synchronous, as the
 * lookup is.
 */
export function stylesheetToRewrite(
	cwd: string,
	report: Report,
	{ named, accepts }: { readonly named?: string; readonly accepts: (css: string) => boolean },
): string | null {
	const lookup = answered(
		lookUpAcceptedOn({ root: resolve(cwd), files: entryFilesOnDisk(), named, accepts }),
	);
	replay(
		lookup.found.map(({ diagnostic }) => diagnostic),
		report,
	);
	return lookup.entry;
}
