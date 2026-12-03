/**
 * Tailwind `@source` → Rainbow Index `@source`.
 *
 * The directive is spelled the same in both and means something different in
 * each. Tailwind resolves a pattern against the stylesheet, accepts a directory,
 * and adds what it names to its automatic detection. Rainbow Index resolves a
 * pattern against the project root, rejects one that leaves it (RI-1404), reads
 * a glob, and lets one positive pattern replace the default scan. Copied
 * verbatim, `@source "../lib"` in `src/app.css` scans nothing — and stops the
 * scan of `src/` too.
 */

import { DEFAULT_PATTERNS, SOURCE_FILE_EXTENSIONS } from "../scanner/source-files.js";
import type { AtRule } from "../css/at-rules.js";
import { stripDirectiveComments } from "../css/comments.js";
import { isExcludedInline, parseSource } from "../directives/source.js";
import { DISCARD } from "../report.js";
import type { Reading, Statement } from "./model.js";
import { removeStatement, replaceStatement } from "./statements.js";
import { manualStep } from "./steps.js";

/** What a `@source` becomes: `text` in its place, and whether it names files to scan, which is what replaces the default scan here. */
interface TranslatedSource {
	readonly text: string;
	readonly positive: boolean;
}

const GLOB_MAGIC = /[*?[\]{}()!]/;

/**
 * The default scan, written out. It goes before the first positive pattern,
 * because that pattern is what switches it off.
 */
const DEFAULT_SOURCES = [
	"/* A `@source` here replaces the default scan rather than adding to it, so the defaults are listed. */",
	...DEFAULT_PATTERNS.map((pattern) => `@source "${pattern}";`),
].join("\n");

/**
 * `path` resolved against `base`, both relative and `/`-separated, or null when
 * it leaves the root they are relative to.
 *
 * Not paths.ts' `normalizePath`: a pattern is glob text, where `\` escapes
 * (`app/\[slug\]`), and that reads `\` as a separator.
 */
function resolveWithin(base: string, path: string): string | null {
	if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return null;
	const segments: string[] = [];
	for (const segment of `${base}/${path}`.split("/")) {
		if (segment === "" || segment === ".") continue;
		if (segment !== "..") segments.push(segment);
		else if (segments.pop() === undefined) return null;
	}
	return segments.join("/");
}

/**
 * A rebased pattern as a glob. Tailwind scans a directory it is pointed at;
 * here a directory matches no files, so one becomes a glob over the files the
 * scanner reads — or, excluded, over everything in it.
 */
function asGlob(pattern: string, negated: boolean): string {
	const last = pattern.slice(pattern.lastIndexOf("/") + 1);
	if (GLOB_MAGIC.test(last) || last.includes(".")) return pattern;
	const prefix = pattern === "" ? "" : `${pattern}/`;
	return negated ? `${prefix}**` : `${prefix}**/*.{${SOURCE_FILE_EXTENSIONS.join(",")}}`;
}

/**
 * What one `@source` becomes, its steps added to the reading. `written` is the
 * at-rule as it appears in the file.
 *
 * The prelude is read as this compiler reads its own `@source`
 * (directives/source.ts), since the two spell it alike: what is translated is
 * what the translation will be read as.
 */
function rebaseSource({ base, steps }: Reading, rule: AtRule, written: string): TranslatedSource {
	const found = `@source ${rule.prelude}`;
	// There is no excluded inline list here.
	if (isExcludedInline(stripDirectiveComments(rule.prelude))) {
		steps.push(manualStep("source/not-inline", found));
		return { text: "", positive: false };
	}
	// Nothing this compiler can read — no prelude, an unquoted pattern, or an
	// `inline()` without its one quoted string — goes out as written, and the
	// build reports it there, so reading it here reports nothing.
	const source = parseSource(stripDirectiveComments(rule.prelude), DISCARD);
	if (source === null) return { text: written, positive: false };
	if (source.kind === "inline") {
		if (source.classes.some((word) => /[{}]/.test(word))) {
			steps.push(manualStep("source/inline-braces", found));
		}
		return { text: written, positive: false };
	}
	const { negated, pattern } = source;

	if (base === null) {
		steps.push(manualStep("source/no-base", found));
		return { text: written, positive: !negated };
	}
	const rebased = resolveWithin(base, pattern);
	if (rebased === null) {
		steps.push(manualStep("source/outside-root", found, pattern));
		return { text: "", positive: false };
	}
	return {
		text: `@source ${negated ? "not " : ""}"${asGlob(rebased, negated)}";`,
		positive: !negated,
	};
}

/**
 * The translator of a run's `@source` statements, one at a time. An entry
 * already migrated has its patterns rooted at the project, and is left alone.
 * The first pattern that names files is the one that switches the default scan
 * off, so the defaults go in front of it: whether they have is the run's, kept
 * here.
 */
export function sourceTranslator(): (reading: Reading, statement: Statement) => void {
	let defaultsPlaced = false;
	return (reading, statement) => {
		if (reading.migrated) return;
		const { rule } = statement;
		const { text, positive } = rebaseSource(
			reading,
			rule,
			reading.input.slice(rule.start, rule.end),
		);
		const withDefaults = positive && !defaultsPlaced;
		defaultsPlaced ||= positive;
		const written = withDefaults ? `${DEFAULT_SOURCES}\n${text}` : text;
		if (written === "") removeStatement(reading, statement);
		else replaceStatement(reading, statement, written);
	};
}
