/**
 * The on-disk cache of the Google Fonts metadata: a JSON array of families the
 * fetch writes and a later build reads instead of the network. File I/O and
 * the format only; which file, how old it may be and whether to read it at all
 * is the policy `google/index.ts` reads from the environment.
 */

import { open as fsOpen, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { replaceFile } from "../../atomic-file.js";
import { diagnostic } from "../../diagnostics.js";
import { errorMessage } from "../../io.js";
import type { Report } from "../../report.js";
import { type GoogleFontMeta, type GoogleFontMetadata, readMeta } from "./client.js";

/** The metadata cache file: as `RI_CACHE_DIR` names it, for messages, and resolved. */
export interface FontCacheFile {
	/** Relative to the working directory, as the author wrote the directory. */
	readonly name: string;
	/** Absolute. */
	readonly path: string;
}

/** The cache file inside `dir`, a directory relative to the working directory `cwd`. */
export function fontCacheFile(dir: string, cwd: string): FontCacheFile {
	const name = `${dir}/google.json`;
	return { name, path: resolve(cwd, name) };
}

/**
 * The families a cache file's text holds, each read as the network's are
 * ({@link readMeta}) — or null for a text that is not what
 * {@link saveFontCache} wrote, or holds no family.
 */
function cachedMetadata(raw: string): Map<string, GoogleFontMeta> | null {
	const parsed: unknown = JSON.parse(raw);
	if (!Array.isArray(parsed)) return null;
	const metadata = new Map<string, GoogleFontMeta>();
	for (const entry of parsed) {
		const meta = readMeta(entry);
		if (meta !== null) metadata.set(meta.family, meta);
	}
	return metadata.size > 0 ? metadata : null;
}

/** What the cache file holds, and when it was written: the policy decides whether that is fresh. */
export interface CachedFontList {
	readonly metadata: GoogleFontMetadata;
	/** The file's modification time, as `fs.Stats.mtimeMs` gives it. */
	readonly mtimeMs: number;
}

/**
 * The metadata the cache file holds and when it was written, or null when
 * there is none to use: no file, or one that is not what {@link saveFontCache}
 * wrote. Read once per load: whether it is fresh, and whether a stale one is
 * still better than nothing, is the caller's to say. Nothing here throws: a
 * cache that cannot be read is a cache that is not there.
 */
export async function readFontCache(file: FontCacheFile): Promise<CachedFontList | null> {
	try {
		const fh = await fsOpen(file.path, "r");
		try {
			const { mtimeMs } = await fh.stat();
			const metadata = cachedMetadata(await fh.readFile("utf-8"));
			return metadata === null ? null : { metadata, mtimeMs };
		} finally {
			await fh.close();
		}
	} catch {
		return null;
	}
}

/** Write `metadata` to the cache file. A failure is RI-1210, and the build goes on. */
export async function saveFontCache(
	file: FontCacheFile,
	metadata: GoogleFontMetadata,
	report: Report,
): Promise<void> {
	try {
		await mkdir(dirname(file.path), { recursive: true });
		await replaceFile(file.path, JSON.stringify([...metadata.values()]));
	} catch (err) {
		report.report(
			diagnostic(
				"RI-1210",
				`Failed to write font cache to ${file.name}: ${errorMessage(err)}. Each build will fetch from Google Fonts. Set RI_CACHE_DIR to a writable path or use RI_OFFLINE=1 with a pre-populated cache.`,
			),
		);
	}
}
