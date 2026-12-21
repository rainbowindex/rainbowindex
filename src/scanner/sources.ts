/**
 * Scanner source discovery — @source pattern resolution and async file scanning.
 */

import { resolve } from "node:path";
import { glob } from "tinyglobby";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { errorMessage, withTimeout } from "../io.js";
import { DEPENDENCY_FOLDER, UNWALKED_FOLDERS } from "../project/folders.js";
import { collect, type Report, replay } from "../report.js";
import { DiagnosticSink } from "../sink.js";
import { compareCodeUnits } from "../text.js";
import type { SourceDirective } from "../theme/resolved-theme.js";
import { replayScan } from "./class-extraction.js";
import { validateGlobPattern, withoutDotSlash } from "./glob-utils.js";
import { readSource } from "./read-source.js";
import { discoverPackageSafelistSources } from "./package-discovery.js";
import { type ScanCache, type ScanPlan, scanCacheFor } from "./scan-cache.js";
import { DEFAULT_PATTERNS, folderGlob } from "./source-files.js";

/**
 * The folders a pass leaves out, as globs, the user's own globs included: the
 * folders no walk of a project's own files enters ({@link UNWALKED_FOLDERS}), but
 * the dependency folder for the pass that reads dependencies.
 *
 * The folders are skipped at the project's root only, where the entry walk
 * skips them at any depth. The two walks answer different questions. The entry
 * walk looks for the project's stylesheet, which is never under a `dist/` or a
 * `public/` at any depth; the scan reads the files its patterns name, and
 * `src/**` names `src/admin/build/Toolbar.tsx` as surely as any other component
 * — a folder named for build output inside the sources is the project's own.
 * The walk's other skips — `out`, `static`, `vendor`, `storage` — are the scan's
 * to read: Laravel's views live there.
 */
function folderExcludes(role: ScanPass["role"]): string[] {
	return [...UNWALKED_FOLDERS]
		.filter((folder) => role === "project" || folder !== DEPENDENCY_FOLDER)
		.map(folderGlob);
}

/** The files every pass leaves out, wherever they are: configs and declarations. */
const FILE_EXCLUDES: readonly string[] = Object.freeze(["**/*.config.*", "**/*.d.ts"]);

/** Maximum total size for one inline @source directive's class content (100 KB). */
export const MAX_INLINE_SOURCE_SIZE = 102_400;

const GLOB_TIMEOUT_MS = 30_000;
const GLOB_TIMEOUT_MESSAGE = `glob() timed out after ${GLOB_TIMEOUT_MS / 1000} s. Check for network filesystem issues or overly broad @source patterns.`;

/** What a scan reads besides its `@source` directives, and through what. */
export interface ScanOptions {
	/**
	 * Absolute globs into the installs of the project's dependencies, which
	 * `safelistSources` declared (package-discovery.ts). Checked where they are
	 * found — relative to the package, no `..` — so the scan trusts them as
	 * they are, where every `@source` pattern is validated: they are absolute
	 * by construction, which is what a user's pattern may never be.
	 */
	readonly dependencies?: readonly string[];
	/** The cache the scan reads through: by default the project's own (scan-cache.ts). */
	readonly cache?: ScanCache;
}

/**
 * One pass of a scan: the globs it runs and what the files it lists are — the
 * project's own, or a dependency's.
 */
interface ScanPass extends ScanPlan {
	readonly role: "project" | "dependencies";
}

/**
 * The globs a scan asks for, as the passes it runs them in. The split is
 * derived from the patterns themselves, so `cwd` plus the passes fully
 * determine what a scan lists.
 *
 * The project pass runs the project's own globs — or the defaults — against
 * every exclude. The dependency pass runs the globs into `node_modules` — an
 * explicit user `@source "node_modules/…"`, and every dependency glob — with
 * the `node_modules/**` exclude lifted. Ignores always beat positives in
 * tinyglobby, so run against the default exclude these would silently match
 * nothing. The exclude compares paths relative to `cwd`, so it hits whenever
 * the dependency's realpath sits inside the project — the normal
 * npm/yarn/pnpm layout. A pass with no globs is not run.
 */
interface ScanPatterns {
	readonly passes: readonly ScanPass[];
	/** Whether the user named a positive glob, which replaces the defaults. */
	readonly userGlobs: boolean;
}

/** A glob to scan, as a `@source "…"` would name it: for a caller that has the pattern alone. */
export function globSource(pattern: string): SourceDirective {
	return { kind: "glob", pattern, negated: false };
}

/** The passes `sources` and `dependencies` ask for; each pattern rejected is RI-1404. */
function planScan(
	sources: readonly SourceDirective[],
	dependencies: readonly string[],
	cwd: string,
	report: Report,
): ScanPatterns {
	const excludes: string[] = [...FILE_EXCLUDES];
	// Defaults kick in only when the USER hasn't supplied any positive @source
	// globs. Dependency globs are additive — they must not suppress the
	// consumer's default `src/**` scan, otherwise their own classes (the ones
	// outside any wrapped safelist()) vanish from the output the moment a
	// single dependency advertises `safelistSources`.
	const userGlobs = sources.some((s) => s.kind === "glob" && !s.negated);
	const patterns: Record<ScanPass["role"], string[]> = {
		project: userGlobs ? [] : [...DEFAULT_PATTERNS],
		dependencies: [],
	};

	for (const src of sources) {
		if (src.kind === "inline") continue;
		// An absolute path or a parent traversal is rejected.
		const err = validateGlobPattern(src.pattern);
		if (err) {
			report.report(diagnostic("RI-1404", `@source pattern rejected: ${err}`));
			continue;
		}
		if (src.negated) {
			excludes.push(src.pattern);
		} else if (withoutDotSlash(src.pattern).startsWith(`${DEPENDENCY_FOLDER}/`)) {
			patterns.dependencies.push(src.pattern);
		} else {
			patterns.project.push(src.pattern);
		}
	}
	patterns.dependencies.push(...dependencies);

	const passes = (["project", "dependencies"] as const)
		.filter((role) => patterns[role].length > 0)
		.map((role) => ({
			role,
			cwd,
			patterns: patterns[role],
			ignore: [...folderExcludes(role), ...excludes],
		}));
	return { passes, userGlobs };
}

/** The files one plan lists, through the cache. */
function listPlan(plan: ScanPlan, cache: ScanCache): Promise<readonly string[]> {
	return cache.list(plan, async () =>
		(
			await withTimeout(
				glob([...plan.patterns], { cwd: plan.cwd, ignore: [...plan.ignore] }),
				GLOB_TIMEOUT_MS,
				GLOB_TIMEOUT_MESSAGE,
			)
		).map((file) => resolve(plan.cwd, file)),
	);
}

/** What the passes of a scan listed. */
interface ListedFiles {
	/** Whether a glob ran and returned: false when there was no pass to run, or one failed (RI-1402). */
	readonly ran: boolean;
	/** Every file listed, sorted, each once. */
	readonly files: readonly string[];
	/** The files the dependency pass listed. */
	readonly dependencyFiles: ReadonlySet<string>;
}

const NOTHING_LISTED: ListedFiles = { ran: false, files: [], dependencyFiles: new Set() };

async function listFiles(
	patterns: ScanPatterns,
	cache: ScanCache,
	report: Report,
): Promise<ListedFiles> {
	if (patterns.passes.length === 0) return NOTHING_LISTED;
	try {
		// The passes are independent; the Set + sort below makes the merged
		// result order-insensitive, so they can run concurrently.
		const lists = await Promise.all(patterns.passes.map((pass) => listPlan(pass, cache)));
		const dependencyFiles = new Set<string>();
		patterns.passes.forEach((pass, i) => {
			if (pass.role === "dependencies") for (const file of lists[i]) dependencyFiles.add(file);
		});
		// Glob yields filesystem-traversal order, which would leak into rule
		// order downstream — sort for deterministic output across machines.
		const files = [...new Set(lists.flat())].sort(compareCodeUnits);
		return { ran: true, files, dependencyFiles };
	} catch (err) {
		report.report(
			diagnostic(
				"RI-1402",
				`Invalid glob pattern, so it was skipped. Check the @source syntax. (${errorMessage(err)})`,
			),
		);
		return NOTHING_LISTED;
	}
}

/**
 * The files `sources` name under `cwd`, sorted — through the cache, which
 * keeps the list while a watcher covers everything it could change by
 * (scanner/scan-cache.ts). The diagnostics are the patterns rejected and the
 * globs that failed; whether an empty list is worth reporting is the scan's
 * decision (RI-1401, {@link scanSources}).
 */
export async function resolveSourceFilesAsync(
	sources: readonly SourceDirective[],
	cwd: string,
	{ dependencies = [], cache = scanCacheFor(cwd) }: ScanOptions = {},
): Promise<{ files: string[]; diagnostics: readonly Diagnostic[] }> {
	const sink = new DiagnosticSink();
	const { files } = await listFiles(planScan(sources, dependencies, cwd, sink), cache, sink);
	return { files: [...files], diagnostics: sink.diagnostics };
}

/** The classes `@source inline(…)` names; a directive over the size limit is RI-1406. */
function collectInlineClasses(sources: readonly SourceDirective[], report: Report): Set<string> {
	const classes = new Set<string>();
	for (const src of sources) {
		if (src.kind !== "inline") continue;
		const items = src.classes;
		let contentLength = 0;
		for (const cls of items) contentLength += cls.length;
		if (contentLength > MAX_INLINE_SOURCE_SIZE) {
			report.report(
				diagnostic(
					"RI-1406",
					`Inline @source content exceeds the ${MAX_INLINE_SOURCE_SIZE} byte limit (${contentLength} bytes), so it was skipped. Shrink it.`,
				),
			);
			continue;
		}
		for (const cls of items) {
			if (cls) classes.add(cls);
		}
	}
	return classes;
}

/** Every class a scan produced, and `authored`, the names `@source inline` lists:
 *  the classes of a scan a compile treats as written by hand. Warnings that accuse
 *  a class of being a typo belong to those alone. */
export interface ScannedClasses {
	classes: Set<string>;
	authored: Set<string>;
}

/** The maximum number of files read at once. */
const CONCURRENCY_LIMIT = 32;

/**
 * `fn` of each of `items`, at most `limit` at once, the answers in the items'
 * order. A sliding window: each worker takes the next item as it finishes, so
 * one slow item stalls no batch, and the answers land in their items' slots
 * whatever order they finish in.
 */
async function mapPool<T, R>(
	items: readonly T[],
	limit: number,
	fn: (item: T) => Promise<R>,
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < items.length) {
			const index = next++;
			results[index] = await fn(items[index]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

/**
 * Every class `sources` reach under `cwd`: the inline ones, and those of every
 * file the patterns name, read through the cache — so a rebuild re-reads only
 * what changed, and re-counts only its classes. What the scan raises goes to
 * `report` in the files' order, whatever order they are read in.
 */
async function scanSources(
	sources: readonly SourceDirective[],
	dependencies: readonly string[],
	cwd: string,
	report: Report,
	cache: ScanCache,
): Promise<ScannedClasses> {
	const classes = collectInlineClasses(sources, report);
	// `@source inline(...)` classes are authored — the user typed them. Copy the
	// set now, before file scanning merges its own finds into `classes`.
	const authored = new Set(classes);
	const patterns = planScan(sources, dependencies, cwd, report);
	const listed = await listFiles(patterns, cache, report);
	const { files } = listed;
	// Zero matches is expected (not warning-worthy) when the user supplied
	// only inline @source content and the searched globs were just the
	// defaults they never asked for. An explicit user glob that matches
	// nothing still warns, inline content or not.
	if (listed.ran && files.length === 0 && !(classes.size > 0 && !patterns.userGlobs)) {
		const searched = patterns.passes.flatMap((pass) => pass.patterns).map((p) => `"${p}"`);
		report.report(
			diagnostic(
				"RI-1401",
				`No source files match ${searched.join(", ")}. Check the @source paths or the project structure.`,
			),
		);
	}

	const results = await mapPool(files, CONCURRENCY_LIMIT, (file) => cache.scan(file));

	for (let i = 0; i < results.length; i++) {
		const result = results[i];
		if (!result.ok) {
			report.report(result.failure);
			continue;
		}
		// A dependency's dist is minified by design, and the long-line guard
		// exists for exactly those files: its warning there is noise, where in
		// the project's own sources it is the one trace of a class list lost.
		replayScan(report, files[i], result, !listed.dependencyFiles.has(files[i]));
	}

	// Classes are the expensive half, and unlike diagnostics they fold into an
	// order-independent set — so the union carries over between rebuilds and
	// only the files whose scan changed are re-folded. Folded into `classes`
	// rather than kept there: that set already carries this call's
	// inline-@source classes, which vary with `sources`.
	for (const cls of cache.union(patterns.passes, results)) classes.add(cls);

	return { classes, authored };
}

/**
 * Shared source collection for the PostCSS plugin and the CLI. The merge
 * order is the cross-surface contract: user `@source` first, surface-provided
 * sources next, auto-discovered dependency globs last — predictable for
 * debugging, identical patterns dedupe at glob expansion time, and identical
 * input produces byte-identical output on both surfaces.
 *
 * `report` is the entry's `classes` stage (compile/stages.ts), which ends in the
 * compile's sink and so carries the entry's `ri-disable` codes.
 * Scan warnings (RI-14xx) report no position in the CSS, so the file-wide
 * comment is the only form that can reach them, and this is the funnel where
 * they enter a project's warnings.
 */
export async function collectProjectClasses(
	themeSources: readonly SourceDirective[],
	surfaceSources: readonly SourceDirective[],
	cwd: string,
	report: Report,
	cache: ScanCache = scanCacheFor(cwd),
): Promise<ScannedClasses> {
	const discovered = discoverPackageSafelistSources(cwd);
	replay(discovered.diagnostics, report);
	return scanSources([...themeSources, ...surfaceSources], discovered.globs, cwd, report, cache);
}

/** One source file a command read outside the build's scan: its text, and what reading it said. */
export interface SourceRead {
	readonly path: string;
	/** Its text, or null for a file that could not be read (RI-1403, in {@link found}). */
	readonly content: string | null;
	/** What reading it said, for the caller to replay where the file is shown. */
	readonly found: readonly Diagnostic[];
}

/**
 * What the files a command's globs name hold, read in parallel and handed
 * back sorted by path — the one pipeline the CLI's `scan` and `migrate` read
 * sources through. `excludes` says which files a glob may name:
 * - `"none"` — every match, `node_modules` included: `rainbowindex scan
 *   node_modules/pkg/dist/*.js` inspects a dependency's safelist on purpose;
 * - `"project"` — the build's own exclusions ({@link resolveSourceFilesAsync}),
 *   so a command reads the files the build would. What resolving the globs
 *   said (a rejected pattern) is the build's to report, and is not repeated.
 */
export async function readSourceFiles(
	globs: readonly string[],
	cwd: string,
	{ excludes }: { readonly excludes: "none" | "project" },
): Promise<SourceRead[]> {
	const paths =
		excludes === "none"
			? [...new Set(await glob([...globs], { cwd }))]
					.sort(compareCodeUnits)
					.map((file) => resolve(cwd, file))
			: (await resolveSourceFilesAsync(globs.map(globSource), cwd)).files;
	return Promise.all(
		paths.map(async (path) => {
			const heard = collect();
			return { path, content: await readSource(path, heard), found: heard.found };
		}),
	);
}
