/**
 * The checks a glob pattern passes before a scan runs it: relative, inside
 * the folder it is read from, and a path at all.
 */

import { climbsOut, isAbsolutePath } from "../paths.js";

/** Why `pattern` may not be scanned, or null when it may: empty, absolute, or climbing out with `..`. */
export function validateGlobPattern(pattern: string): string | null {
	if (!pattern.trim()) {
		return "Glob pattern is empty.";
	}
	if (pattern.includes("\0")) {
		return "Glob pattern contains a null byte, which is invalid in file paths.";
	}
	if (isAbsolutePath(pattern)) {
		return `Glob pattern "${pattern}" must be relative, not absolute.`;
	}
	if (climbsOut(pattern)) {
		return `Glob pattern "${pattern}" must not traverse parent directories (".."). Restructure your project layout so source files are within the project root, or use @source with a pattern rooted at the project directory.`;
	}
	return null;
}

/** `pattern` as it is matched, without a leading `./`: `./src/**` and `src/**` name one set of files. */
export function withoutDotSlash(pattern: string): string {
	return pattern.replace(/^\.\//, "");
}
