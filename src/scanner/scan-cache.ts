/**
 * What the scanner keeps between two scans of one project, and what makes
 * keeping it safe.
 *
 * A rebuild reads the same files as the build before it, and almost all of them
 * have not changed. So each file's scan is kept, keyed on its path and checked
 * against its size and modification time, and the class union is kept as a
 * multiset that re-folds only the files whose scan changed: a rebuild re-reads
 * what was edited and re-counts only its classes.
 *
 * Checking still costs one `stat()` per file — two thousand of them to learn
 * that one changed — and the glob that lists the files walks the tree again.
 * Both can be skipped for a file a watcher covers, because the watcher says when
 * it changes, and for a list whose every file and folder it covers, because the
 * watcher says when a file is added or deleted there. That is the bargain the
 * dev server and `--watch` make ({@link attachWatcher}), and it holds only as
 * far as the watcher reaches. `--watch` ignores `node_modules` and hidden
 * folders, and the scan reads a dependency's `safelist()` sources there, often
 * through a symbolic link to a workspace package outside the project; when every
 * cached file was trusted, an edit to one of those was never read again for the
 * rest of the session. So a file the watcher does not cover is checked the way a
 * one-shot build checks it, whoever is watching.
 *
 * One cache per project root ({@link scanCacheFor}), the way the project model
 * keeps one project per root (project/project.ts): the PostCSS plugin the Vite
 * plugin injects scans through the cache the Vite plugin's watcher is attached
 * to, without either of them passing it to the other.
 */

import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { errorMessage, withTimeout } from "../io.js";
import { BoundedMap } from "../memo.js";
import type { Report } from "../report.js";
import { type FileScan, scanFile } from "./class-extraction.js";

/** Skip files larger than 1 MB to prevent OOM on accidentally matched binary/generated files. */
export const MAX_FILE_SIZE = 1_048_576;

const FILE_IO_TIMEOUT_MS = 10_000;

/**
 * Kept scans per cache. At the cap the oldest kept scan makes room for the
 * new one, in insertion order ({@link BoundedMap}'s oldest-first policy): a
 * project that large loses one scan per new file, never all of them at once,
 * which is what this bound and {@link MAX_CACHES} must not do. Not an LRU —
 * promoting a hit would cost a delete and a re-insert on the steady-state
 * path of every rebuild, for a bound that real projects do not reach — and a
 * scan that falls off costs its file one `stat()` and one read on the next
 * rebuild.
 */
const MAX_FILES = 20_000;

/**
 * File lists and class unions kept per cache: one per distinct set of
 * patterns. Both empty wholesale at the cap ({@link BoundedMap}): a project
 * with fifty distinct plans in one session is not one, so the cheap bound is
 * the right one.
 */
const MAX_LISTS = 50;

/**
 * The globs of one pass of a scan: what a kept file list and a kept class
 * union are the answer to, since the same plan lists the same files until a
 * watcher says otherwise. The cache keys itself on it, so no caller spells a
 * key.
 */
export interface ScanPlan {
	readonly cwd: string;
	readonly patterns: readonly string[];
	readonly ignore: readonly string[];
}

/** The key one plan is kept under. `\0` and `\u0001` appear in no pattern. */
function planKey(plan: ScanPlan): string {
	return [plan.cwd, plan.patterns.join("\0"), plan.ignore.join("\0")].join("\u0001");
}

/** Characters that make a path segment a pattern rather than a folder name. */
const GLOB_MAGIC_RE = /[*?[\]{}()!]/;

/**
 * The folder a glob matches only below: its segments up to the first one that
 * is a pattern. A watcher that covers it reports every file the glob could
 * start to match.
 */
function globBase(cwd: string, pattern: string): string {
	const segments = pattern.split("/");
	const literal: string[] = [];
	for (const segment of segments.slice(0, -1)) {
		if (GLOB_MAGIC_RE.test(segment)) break;
		literal.push(segment);
	}
	return resolve(cwd, literal.join("/"));
}

/**
 * Roots with a cache of their own: a monorepo's worth of apps, like the kept
 * projects. The oldest root's cache makes room for a ninth, as a kept scan does.
 */
const MAX_CACHES = 8;

/** RI-1403: a source file a scan could not read, and went past. */
function unreadableSource(file: string, err: unknown): Diagnostic {
	return diagnostic(
		"RI-1403",
		`Couldn't read this source file, so it was skipped. (${errorMessage(err)})`,
		{ file },
	);
}

/**
 * What the source file at `path` holds, or `null`, said with RI-1403, when it
 * cannot be read: the one read of a single source outside a cached scan, for
 * the CLI commands that read files one by one (cli/scan.ts, cli/migrate.ts).
 */
export async function readSource(path: string, report: Report): Promise<string | null> {
	try {
		return await readFile(path, "utf-8");
	} catch (err) {
		report.report(unreadableSource(path, err));
		return null;
	}
}

/**
 * One file's scan — its classes, what reading it raised and its RI-1411 count
 * ({@link FileScan}) — or why it could not be read: RI-1403, RI-1405.
 */
export type FileScanResult =
	| ({ readonly ok: true } & FileScan)
	| { readonly ok: false; readonly failure: Diagnostic };

interface KeptScan {
	/** What the file was read at, or `null` when only a watcher vouches for the scan. */
	readonly stamp: { readonly mtimeMs: number; readonly size: number } | null;
	/** The watch that last vouched for it — see {@link ScanCache.watch}. */
	readonly watch: number;
	readonly result: FileScanResult;
}

/**
 * The cache's two generations, read before a glob, a `stat()` or a read is
 * awaited: what that await brings back may be kept only if neither moved
 * while it was in flight ({@link ScanCache.commit}).
 */
interface Moment {
	readonly changes: number;
	readonly watch: number;
}

/**
 * Running union of per-file scan results, held as a multiset so a rebuild pays
 * only for the files that changed. Re-unioning from scratch costs one Set.add
 * per class occurrence — 480k adds to rediscover the same 420 classes on a
 * 2000-file project — and an edit to one file would pay all of it.
 *
 * `counts` is what makes the incremental step sound: a class stays in the union
 * until the last file mentioning it stops doing so. `results` is index-aligned
 * with the scanned file list, and a kept scan is returned by identity, so
 * `results[i] !== previous[i]` marks exactly the files to re-fold.
 */
interface ClassUnion {
	results: readonly FileScanResult[];
	readonly counts: Map<string, number>;
	readonly classes: Set<string>;
}

/**
 * What a host's file watcher has to offer: its events. Chokidar's and Vite's
 * both fit. `add` and `unlink` may arrive without a path, which only costs the
 * kept file lists.
 */
export interface FileWatcher {
	on(event: string, listener: (path?: string) => void): unknown;
	off(event: string, listener: (path?: string) => void): unknown;
}

export class ScanCache {
	private readonly files = new BoundedMap<string, KeptScan>(MAX_FILES, { evict: "oldest" });
	private readonly lists = new BoundedMap<string, readonly string[]>(MAX_LISTS);
	private readonly unions = new BoundedMap<string, ClassUnion>(MAX_LISTS);
	/** What each attached watcher covers, by absolute path. */
	private readonly coverage = new Set<(path: string) => boolean>();
	/**
	 * Bumped by every change a watcher or a host reports, so a glob or a read in
	 * flight when one arrived is not kept: what it holds predates the change. It
	 * costs one extra glob or read at most. Read with {@link watch} before any
	 * await ({@link moment}), and checked with it by the one write that keeps
	 * what the await brought back ({@link commit}).
	 */
	private changes = 0;
	/**
	 * Which watch vouches for a kept scan, bumped whenever a watcher comes or
	 * goes. A scan kept before a watcher was attached may have gone stale before
	 * it started listening, so it is checked once more before it is trusted, and
	 * one a watcher vouched for is on its own again once that watcher leaves.
	 */
	private watch = 0;

	/** Whether a watcher attached to this cache reports what happens at `path`. */
	private covers(path: string): boolean {
		for (const covered of this.coverage) if (covered(path)) return true;
		return false;
	}

	/**
	 * The scan of one file: kept while a watcher covering it has not reported a
	 * change, or while its size and modification time are the ones it was read at.
	 */
	async scan(file: string): Promise<FileScanResult> {
		const kept = this.files.get(file);
		if (kept !== undefined && kept.watch === this.watch && this.covers(file)) return kept.result;
		const at = this.moment();
		try {
			const stats = await withTimeout(stat(file), FILE_IO_TIMEOUT_MS, "stat() timed out");
			const stamp = { mtimeMs: stats.mtimeMs, size: stats.size };
			if (kept?.stamp && kept.stamp.mtimeMs === stamp.mtimeMs && kept.stamp.size === stamp.size) {
				this.commit(file, { ...kept, watch: at.watch }, at);
				return kept.result;
			}
			const result =
				stats.size > MAX_FILE_SIZE
					? tooLarge(file, stats.size)
					: scanned(
							file,
							await withTimeout(
								readFile(file, "utf-8"),
								FILE_IO_TIMEOUT_MS,
								"readFile() timed out",
							),
						);
			this.commit(file, { stamp, watch: at.watch, result }, at);
			return result;
		} catch (err) {
			return { ok: false, failure: unreadableSource(file, err) };
		}
	}

	/** Both generations, as they stand before an await. */
	private moment(): Moment {
		return { changes: this.changes, watch: this.watch };
	}

	/** Whether nothing moved since `at`: no change reported, no watcher come or gone. */
	private still(at: Moment): boolean {
		return at.changes === this.changes && at.watch === this.watch;
	}

	/**
	 * Keep `scan` for `file`, read since `at`, unless a generation moved while it
	 * was in flight. A change reported then may postdate what it read; a watcher
	 * attached then may have missed an edit before it listened, and a stamp read
	 * before that edit still matches — vouched for by that watcher, the stale
	 * scan would be served without a `stat()` until the file changed again. Not
	 * kept, it costs the next scan one `stat()`.
	 */
	private commit(file: string, scan: KeptScan, at: Moment): void {
		if (this.still(at)) this.files.set(file, scan);
	}

	/**
	 * Scan `file` again from `content`, the text a host just read for a change
	 * it is handling, and keep it for the next scan: whether its class set
	 * changed. A file never scanned before has changed.
	 *
	 * The Vite plugin asks this on a hot update, to learn whether the edit can
	 * change the CSS at all, and the compile that follows reads the scan kept
	 * here rather than reading and extracting the file a second time. Kept with
	 * no stamp, because the host read the text rather than this cache: only a
	 * watcher covering the file vouches for it, and without one it is read again.
	 */
	refresh(file: string, content: string): boolean {
		// Spelled as the scan spells it: Vite hands over `C:/…` where a glob
		// resolved to `C:\…`.
		const path = resolve(file);
		this.changes++;
		const before = this.files.get(path)?.result;
		const size = Buffer.byteLength(content);
		const result = size > MAX_FILE_SIZE ? tooLarge(path, size) : scanned(path, content);
		this.files.set(path, { stamp: null, watch: this.watch, result });
		return !sameClasses(before, result);
	}

	/** Drop the kept scan of `file`, which a watcher saw change. */
	forget(file: string): void {
		this.changes++;
		this.files.delete(resolve(file));
	}

	/**
	 * The files `plan` lists, globbed again unless a watcher covers every folder
	 * its patterns start from and every file it matched — then an add or a
	 * delete there is reported, and the list is kept until one is. With no
	 * watcher attached nothing is kept: a one-shot build has nobody to report
	 * the next file.
	 */
	async list(plan: ScanPlan, glob: () => Promise<string[]>): Promise<readonly string[]> {
		const key = planKey(plan);
		const kept = this.lists.get(key);
		if (kept !== undefined) return kept;
		const at = this.moment();
		const files = await glob();
		if (
			this.still(at) &&
			this.coverage.size > 0 &&
			plan.patterns.every((pattern) => this.covers(globBase(plan.cwd, pattern))) &&
			files.every((file) => this.covers(file))
		) {
			this.lists.set(key, files);
		}
		return files;
	}

	/** A file was added or deleted somewhere a watcher covers: every kept list may be missing it. */
	forgetLists(): void {
		this.changes++;
		this.lists.clear();
	}

	/**
	 * The classes of every result, folded into the union kept for `plans` — the
	 * passes that listed the files, so two entries scanning different trees
	 * each keep their own rather than restarting one another's.
	 *
	 * A list of a different length restarts the union: the index alignment the
	 * diff relies on is gone. Any other reshuffle is still correct, because the
	 * multiset is a sum over slots — it just re-folds more slots than it needs to.
	 */
	union(plans: readonly ScanPlan[], results: readonly FileScanResult[]): ReadonlySet<string> {
		const key = plans.map(planKey).join("\u0002");
		const kept = this.unions.get(key);
		if (kept === undefined || kept.results.length !== results.length) {
			const union: ClassUnion = { results, counts: new Map(), classes: new Set() };
			for (const result of results) fold(union, result, 1);
			this.unions.set(key, union);
			return union.classes;
		}
		for (let i = 0; i < results.length; i++) {
			if (kept.results[i] === results[i]) continue;
			fold(kept, kept.results[i], -1);
			fold(kept, results[i], 1);
		}
		kept.results = results;
		return kept.classes;
	}

	/** Hand trust to a watcher: see {@link attachWatcher}. */
	attach(covers: (path: string) => boolean): () => void {
		this.coverage.add(covers);
		this.watch++;
		return () => {
			if (!this.coverage.delete(covers)) return;
			this.watch++;
			this.forgetLists();
		};
	}
}

/** A file over the size limit: skipped, and said so. */
function tooLarge(file: string, size: number): FileScanResult {
	return {
		ok: false,
		failure: diagnostic(
			"RI-1405",
			`This source file (${size} bytes) exceeds the ${MAX_FILE_SIZE} byte limit, so it was skipped. Exclude it or split it.`,
			{ file },
		),
	};
}

function scanned(file: string, content: string): FileScanResult {
	return { ok: true, ...scanFile({ path: file, content }) };
}

/** Whether two scans read the same classes; a failed or missing one never does. */
function sameClasses(before: FileScanResult | undefined, after: FileScanResult): boolean {
	if (before === undefined || !before.ok || !after.ok) return false;
	if (before.classes.size !== after.classes.size) return false;
	for (const cls of after.classes) if (!before.classes.has(cls)) return false;
	return true;
}

/** Fold one file's classes into the multiset; `delta` is +1 to add, -1 to drop. */
function fold(union: ClassUnion, result: FileScanResult, delta: 1 | -1): void {
	if (!result.ok) return;
	for (const cls of result.classes) {
		const next = (union.counts.get(cls) ?? 0) + delta;
		if (next > 0) {
			union.counts.set(cls, next);
			if (delta === 1) union.classes.add(cls);
		} else {
			union.counts.delete(cls);
			union.classes.delete(cls);
		}
	}
}

const caches = new BoundedMap<string, ScanCache>(MAX_CACHES, { evict: "oldest" });

/**
 * The scan cache of the project at `root`: every scan of that root reads
 * through it unless a caller hands one of its own, and a host that watches the
 * root attaches its watcher to it.
 */
export function scanCacheFor(root: string): ScanCache {
	return caches.getOrCreate(resolve(root), () => new ScanCache());
}

/**
 * Let `watcher` vouch for what it covers in `cache`, until the returned
 * function detaches it.
 *
 * `covers(path)` answers, for an absolute path, whether the watcher reports a
 * change to that file — or, for a folder, a file added or deleted anywhere
 * below it. It must not say yes to anything the watcher ignores: a covered file
 * is served without a `stat()`, so an edit the watcher misses is an edit the
 * build never reads. The watcher reports absolute paths, as Vite's does and
 * chokidar's does when it watches an absolute one.
 */
export function attachWatcher(
	cache: ScanCache,
	watcher: FileWatcher,
	covers: (path: string) => boolean,
): () => void {
	const changed = (path?: string): void => {
		if (path !== undefined) cache.forget(path);
	};
	const addedOrDeleted = (path?: string): void => {
		cache.forgetLists();
		changed(path);
	};
	const folderDeleted = (): void => cache.forgetLists();
	const detach = cache.attach(covers);
	watcher.on("change", changed);
	watcher.on("add", addedOrDeleted);
	watcher.on("unlink", addedOrDeleted);
	watcher.on("unlinkDir", folderDeleted);
	return () => {
		watcher.off("change", changed);
		watcher.off("add", addedOrDeleted);
		watcher.off("unlink", addedOrDeleted);
		watcher.off("unlinkDir", folderDeleted);
		detach();
	};
}
