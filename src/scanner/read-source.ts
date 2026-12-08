/**
 * Reading one source file outside a cached scan, and RI-1403, what a scan
 * says of a source it could not read.
 */

import { readFile } from "node:fs/promises";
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

/** What the source file at `path` holds, or `null`, said with RI-1403, when it cannot be read. */
export async function readSource(path: string, report: Report): Promise<string | null> {
	try {
		return await readFile(path, "utf-8");
	} catch (err) {
		report.report(unreadableSource(path, err));
		return null;
	}
}
