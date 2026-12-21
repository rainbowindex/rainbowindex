/**
 * Reading one source file outside a cached scan, and what every scan says of
 * a source it went past: RI-1403, one it could not read, and RI-1405, one too
 * large to read. The cached scan (scan-cache.ts) and this read hold a source to
 * the same limit, so a command that reads sources itself skips what a build
 * skips.
 */

import { readFile, stat } from "node:fs/promises";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { errorMessage } from "../io.js";
import type { Report } from "../report.js";

/** RI-1403: a source file a scan could not read, and went past. */
export function unreadableSource(file: string, err: unknown): Diagnostic {
	return diagnostic(
		"RI-1403",
		`Couldn't read this source file, so it was skipped. (${errorMessage(err)})`,
		{ file },
	);
}

/** Skip files larger than 1 MB to prevent OOM on accidentally matched binary/generated files. */
export const MAX_FILE_SIZE = 1_048_576;

/** RI-1405: a source file over {@link MAX_FILE_SIZE}, `size` bytes, which a scan went past. */
export function oversizedSource(file: string, size: number): Diagnostic {
	return diagnostic(
		"RI-1405",
		`This source file (${size} bytes) exceeds the ${MAX_FILE_SIZE} byte limit, so it was skipped. Exclude it or split it.`,
		{ file },
	);
}

/**
 * What the source file at `path` holds, or `null` when it is not read: said
 * with RI-1403 when it cannot be, and RI-1405 when it is over the limit.
 */
export async function readSource(path: string, report: Report): Promise<string | null> {
	try {
		const { size } = await stat(path);
		if (size > MAX_FILE_SIZE) {
			report.report(oversizedSource(path, size));
			return null;
		}
		return await readFile(path, "utf-8");
	} catch (err) {
		report.report(unreadableSource(path, err));
		return null;
	}
}
