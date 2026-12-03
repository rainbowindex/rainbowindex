/**
 * The disk, as the Node surfaces of the project model probe and read it, so the
 * resolver, the entry lookup and the config reader cannot disagree about what is
 * there.
 *
 * Each caller keeps its own policy on what a read means — the resolver passes
 * a folder over for the next path an alias names, the lookup reports one
 * (RI-1404) because something is on a candidate path and it is not what it
 * names — and this module says only what it found. Node-only: the editor entry
 * never reaches it.
 */

import { readFileSync, type Stats, statSync } from "node:fs";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { errorCode, errorMessage, stripBOM } from "../io.js";
import { type DiskMiss, MISSING } from "./file-miss.js";
import type { Stamp } from "./stamps.js";

/**
 * What is at `path`: its stats, or `undefined` when nothing is there or the
 * path cannot be followed (a file where a folder was named). Any other failure
 * — a folder on the way that is not ours to read — throws, because something
 * is there and the caller has to say so.
 */
function statOf(path: string): Stats | undefined {
	try {
		return statSync(path, { throwIfNoEntry: false });
	} catch (err) {
		if (errorCode(err) === "ENOTDIR") return undefined;
		throw err;
	}
}

/**
 * A file's mtime, or `undefined` when nothing is there to stamp — nothing on
 * the path, or a path that cannot be followed: the stamp every Node cache keeps
 * (project/stamps.ts).
 */
export function stampOnDisk(path: string): Stamp {
	try {
		return statOf(path)?.mtimeMs;
	} catch {
		return undefined;
	}
}

/**
 * Whether `path` is a file the lookup can take as an entry: there, and a file
 * rather than a folder. What the entry `css` in rainbowindex.json names, and a
 * named entry, are held to.
 */
export function isFileOnDisk(path: string): boolean {
	return statOf(path)?.isFile() ?? false;
}

/**
 * The text of the file at `path`, whole, whatever its size — `rainbowindex.json`
 * — or `undefined` when nothing is there. A file that is there and cannot be
 * read throws, and so does a folder: the caller says RI-1613 with the reason.
 */
export function readTextFile(path: string): string | undefined {
	if (statOf(path) === undefined) return undefined;
	return readFileSync(path, "utf8");
}

/**
 * The stylesheet at `path`, read — capped at the directive size limit, and
 * without its BOM: at the head of an inlined file a BOM lands mid-stylesheet,
 * where the directive tokenizer reads it as part of the first token — or why
 * there is none to read.
 */
export function readStylesheetFile(path: string): string | DiskMiss {
	let stats: Stats | undefined;
	try {
		stats = statOf(path);
	} catch (err) {
		return { reason: "unreadable", message: errorMessage(err) };
	}
	if (stats === undefined) return MISSING;
	if (!stats.isFile()) return { reason: "not-a-file" };
	if (stats.size > MAX_DIRECTIVE_INPUT_SIZE) return { reason: "too-large", bytes: stats.size };
	try {
		return stripBOM(readFileSync(path, "utf8"));
	} catch (err) {
		// Gone between the stat and the read, or replaced by a folder: nothing
		// there to read, as the stat would have said a moment later.
		const code = errorCode(err);
		if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR") return MISSING;
		return { reason: "unreadable", message: errorMessage(err) };
	}
}
