/**
 * The scan cache (scanner/scan-cache.ts): per project root (`scanCacheFor`), a
 * file's scan is kept against its mtime and size, a file list against the plan
 * that globbed it, and the class union against the plans and the scans folded
 * into it. A watcher attached to a cache vouches for the files it covers, which
 * then skip their stat.
 *
 * The default cache is per root, so each test has a root of its own.
 */

import { chmodSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
	attachWatcher,
	type FileScanResult,
	type FileWatcher,
	MAX_FILE_SIZE,
	ScanCache,
	type ScanPlan,
} from "../../src/scanner/scan-cache.js";
import {
	collectProjectClasses,
	globSource,
	resolveSourceFilesAsync,
} from "../../src/scanner/sources.js";
import { DiagnosticSink } from "../../src/sink.js";
import type { SourceDirective } from "../../src/theme/resolved-theme.js";
import { codesOf, withCode } from "../helpers/diagnostics.js";
import { testProject, write } from "../helpers/test-project.js";

const SOURCES: SourceDirective[] = [globSource("src/**/*.tsx")];

/**
 * What a build's scan of `sources` under `root` yields (`collectProjectClasses`):
 * the classes, and what the scan raised, deduplicated and held to a budget as a
 * compile's warnings are. The project safelists no dependency, so `sources` are
 * all it reads.
 */
async function scanProject(sources: readonly SourceDirective[], root: string, cache?: ScanCache) {
	const sink = new DiagnosticSink();
	const scanned = await collectProjectClasses(sources, [], root, sink, cache);
	return { ...scanned, diagnostics: sink.diagnostics };
}

/**
 * A read held back while `hold` is set, so a test can move the file under it;
 * and a `stat()` held while `holdStat` is, taken when asked but answered only
 * when released, so a test can move the file after the stamp was read.
 */
const reads = vi.hoisted(() => ({
	hold: false,
	held: [] as Array<(text: string) => void>,
	holdStat: false,
	heldStats: [] as Array<() => void>,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
	const real = await importOriginal<typeof import("node:fs/promises")>();
	return {
		...real,
		readFile: (...args: Parameters<typeof real.readFile>) =>
			reads.hold
				? new Promise<string>((resolve) => {
						reads.held.push(resolve);
					})
				: real.readFile(...args),
		stat: (...args: Parameters<typeof real.stat>) => {
			if (!reads.holdStat) return real.stat(...args);
			const taken = real.stat(...args);
			return new Promise((resolve, reject) => {
				reads.heldStats.push(() => {
					taken.then(resolve, reject);
				});
			});
		},
	};
});

/** Scan `file` through `cache` with its read held at the text it found, and let `overtake` happen before it lands. */
async function scanOvertaken(
	cache: ScanCache,
	file: string,
	text: string,
	overtake: () => void,
): Promise<void> {
	reads.hold = true;
	const inFlight = cache.scan(file);
	await vi.waitFor(() => expect(reads.held).toHaveLength(1));
	reads.hold = false;
	overtake();
	reads.held.splice(0).forEach((resolve) => {
		resolve(text);
	});
	await inFlight;
}

describe("a file's scan", () => {
	test("is the same on a second scan of unchanged files", async () => {
		const root = testProject({
			"src/A.tsx": '<div className="flex items-center">',
			"src/B.tsx": '<div className="underline">',
		});
		const first = await scanProject(SOURCES, root);
		const second = await scanProject(SOURCES, root);
		expect([...second.classes].sort()).toEqual([...first.classes].sort());
		expect(second.classes).toContain("flex");
		expect(second.classes).toContain("underline");
	});

	test("is kept while the mtime and size are, the stale content replayed", async () => {
		const root = testProject();
		const file = write(root, "src/A.tsx", '<div className="flex-one">');
		// Pin mtime to whole milliseconds up front — utimesSync can't restore
		// the filesystem's sub-ms precision, which would fake a cache miss.
		const pinned = new Date(Math.floor(statSync(file).mtimeMs));
		utimesSync(file, pinned, pinned);
		await scanProject(SOURCES, root);
		// Same byte length, restored mtime: the cache serves the old result
		// without re-reading. This fails if the cache stops being consulted.
		write(root, "src/A.tsx", '<div className="flex-two">');
		utimesSync(file, pinned, pinned);
		const { classes } = await scanProject(SOURCES, root);
		expect(classes).toContain("flex-one");
		expect(classes).not.toContain("flex-two");
	});

	test("is read again when the file changes, and a sibling keeps its own", async () => {
		const root = testProject({
			"src/A.tsx": '<div className="old-class">',
			"src/B.tsx": '<div className="sibling-class">',
		});
		expect((await scanProject(SOURCES, root)).classes).toContain("old-class");
		// A different size and a fresh mtime invalidate the entry.
		write(root, "src/A.tsx", '<div className="brand-new-class">');
		const { classes } = await scanProject(SOURCES, root);
		expect(classes).toContain("brand-new-class");
		expect(classes).not.toContain("old-class");
		expect(classes).toContain("sibling-class");
	});

	test("is read again for a same-size edit with a newer mtime", async () => {
		const root = testProject();
		const file = write(root, "src/A.tsx", '<div className="flex-one">');
		expect((await scanProject(SOURCES, root)).classes).toContain("flex-one");
		// Same byte length, mtime bumped: kills a cache that compares size alone
		// (the common editor-save case).
		write(root, "src/A.tsx", '<div className="flex-two">');
		const future = new Date(statSync(file).mtimeMs + 5_000);
		utimesSync(file, future, future);
		const { classes } = await scanProject(SOURCES, root);
		expect(classes).toContain("flex-two");
		expect(classes).not.toContain("flex-one");
	});

	test("replays what reading the file raised", async () => {
		const root = testProject({ "src/A.tsx": '<div className="hover:{p-1 p-2}">\n' });
		const first = withCode(await scanProject(SOURCES, root), "RI-1413");
		expect(first.length).toBeGreaterThan(0);
		expect(withCode(await scanProject(SOURCES, root), "RI-1413")).toEqual(first);
	});

	// Root reads 0o000 files, so the EACCES this relies on never fires.
	test.skipIf(process.getuid?.() === 0)(
		"is not kept when the file could not be read (RI-1403), which names the file",
		async () => {
			const root = testProject();
			const file = write(root, "src/Unreadable.tsx", '<div className="recovered-class">');
			// chmod leaves mtime and size untouched, so a kept RI-1403 would replay
			// the failure forever.
			chmodSync(file, 0o000);
			try {
				const first = await scanProject(SOURCES, root);
				expect(withCode(first, "RI-1403")).toEqual([expect.stringContaining("Unreadable.tsx")]);
			} finally {
				chmodSync(file, 0o644);
			}
			const second = await scanProject(SOURCES, root);
			expect(second.classes).toContain("recovered-class");
			expect(codesOf(second)).not.toContain("RI-1403");
		},
	);

	test("is kept as a failure when the file is too large (RI-1405), and replayed", async () => {
		const root = testProject({ "src/big.tsx": "x".repeat(MAX_FILE_SIZE + 1) });
		expect(codesOf(await scanProject(SOURCES, root))).toEqual(["RI-1405"]);
		expect(codesOf(await scanProject(SOURCES, root))).toEqual(["RI-1405"]);
	});
});

describe("the class union", () => {
	test("drops a class only when the last file using it stops", async () => {
		// Each rewrite changes the byte length, so the cache sees a new size even
		// when two writes land in the same millisecond.
		const root = testProject({
			"src/A.tsx": '<div className="flex underline">',
			"src/B.tsx": '<div className="flex italic">',
		});
		const scan = async () => (await scanProject(SOURCES, root)).classes;
		expect(await scan()).toEqual(new Set(["flex", "underline", "italic"]));

		// A alone had "underline", so dropping it there drops it everywhere.
		write(root, "src/A.tsx", '<div className="flex">');
		expect(await scan()).toEqual(new Set(["flex", "italic"]));

		// A gives up "flex" too, but B still has it — the count, not the edit,
		// decides. This is what a plain "remove what the file had" would break.
		write(root, "src/A.tsx", '<div className="truncate">');
		expect(await scan()).toEqual(new Set(["flex", "italic", "truncate"]));

		// Now the last mention goes.
		write(root, "src/B.tsx", '<div className="italic">');
		expect(await scan()).toEqual(new Set(["italic", "truncate"]));

		// A file appearing changes the list length, restarting the union.
		write(root, "src/C.tsx", '<div className="underline">');
		expect(await scan()).toEqual(new Set(["italic", "truncate", "underline"]));
	});

	test("is kept per set of plans", () => {
		const cache = new ScanCache();
		const a: ScanPlan = { cwd: "/p", patterns: ["a/**"], ignore: [] };
		const b: ScanPlan = { cwd: "/p", patterns: ["b/**"], ignore: [] };
		const scan = (...classes: string[]): FileScanResult => ({
			ok: true,
			classes: new Set(classes),
			diagnostics: [],
			longLinesDropped: 0,
		});
		const first = scan("flex");
		expect([...cache.union([a], [first])]).toEqual(["flex"]);
		expect([...cache.union([b], [scan("grid")])]).toEqual(["grid"]);
		// The same plans and the same kept result: nothing is re-folded, and a
		// changed slot is.
		expect([...cache.union([a], [first])]).toEqual(["flex"]);
		expect([...cache.union([a], [scan("underline")])]).toEqual(["underline"]);
		expect([...cache.union([a, b], [first, scan("grid")])].sort()).toEqual(["flex", "grid"]);
	});
});

/** An emitter standing in for a host's watcher: what the test reports is all it reports. */
function fakeWatcher() {
	const listeners = new Map<string, Set<(path?: string) => void>>();
	const watcher: FileWatcher = {
		on(event, listener) {
			const set = listeners.get(event) ?? new Set();
			set.add(listener);
			listeners.set(event, set);
		},
		off(event, listener) {
			listeners.get(event)?.delete(listener);
		},
	};
	const emit = (event: string, path?: string) => {
		for (const listener of listeners.get(event) ?? []) listener(path);
	};
	return { watcher, emit };
}

describe("a file list", () => {
	test("is kept per plan: same globs and excludes, same list", async () => {
		const cache = new ScanCache();
		attachWatcher(cache, fakeWatcher().watcher, () => true);
		const plan: ScanPlan = { cwd: "/p", patterns: ["src/**/*.tsx"], ignore: ["dist/**"] };
		const same: ScanPlan = { cwd: "/p", patterns: ["src/**/*.tsx"], ignore: ["dist/**"] };
		const other: ScanPlan = { cwd: "/p", patterns: ["src/**/*.tsx"], ignore: [] };
		let globs = 0;
		const glob = async () => {
			globs++;
			return ["/p/src/a.tsx"];
		};
		expect(await cache.list(plan, glob)).toEqual(["/p/src/a.tsx"]);
		expect(await cache.list(same, glob)).toEqual(["/p/src/a.tsx"]);
		expect(globs).toBe(1);
		await cache.list(other, glob);
		expect(globs).toBe(2);
	});
});

describe("a watcher", () => {
	/** It watches the project's sources and nothing under `node_modules`, as `--watch` does. */
	const covers = (path: string) => !path.includes("node_modules");

	/** A project file the watcher covers, and a dependency's it does not, and the globs naming both. */
	function project() {
		const root = testProject({
			"src/App.tsx": '<div className="flex">',
			"node_modules/lib/dist/index.js": 'safelist("underline");',
		});
		const sources: SourceDirective[] = [...SOURCES, globSource("node_modules/lib/dist/**/*.js")];
		const cache = new ScanCache();
		const scan = async (only = sources) => (await scanProject(only, root, cache)).classes;
		return { root, cache, scan, file: join(root, "src/App.tsx") };
	}

	test("vouches for a covered file until it reports the file changed", async () => {
		const { root, cache, scan, file } = project();
		const { watcher, emit } = fakeWatcher();
		const detach = attachWatcher(cache, watcher, covers);
		// A scan kept from before the watcher came is checked once, then trusted.
		expect(await scan()).toContain("flex");
		await scan();

		// The covered file skips its stat, so an edit nobody reported stays
		// invisible — the bargain that saves a rebuild one stat per file.
		write(root, "src/App.tsx", '<div className="underline italic">');
		expect(await scan()).toContain("flex");
		expect(await scan()).not.toContain("italic");

		emit("change", file);
		const classes = await scan();
		expect(classes).toContain("italic");
		expect(classes).not.toContain("flex");

		// Detached, the stat is back and an unreported edit is seen again.
		detach();
		write(root, "src/App.tsx", '<div className="truncate">');
		expect(await scan()).toContain("truncate");
	});

	test("does not vouch for a stamp read before it attached, when an edit came first", async () => {
		// The stamp is read, a watcher attaches, the file is edited before the
		// watcher listens, and the stale stamp still matches: vouched for by the
		// new watcher, the old scan would be served without a stat() until the
		// file changed again. Both generations are read before the await, so it
		// is not kept, and the next scan checks the file.
		const { root, cache, file } = project();
		const pinned = new Date(Math.floor(Date.now() / 1000) * 1000);
		write(root, "src/App.tsx", '<div className="flex-one">');
		utimesSync(file, pinned, pinned);
		expect((await cache.scan(file)).ok).toBe(true);

		reads.holdStat = true;
		const inFlight = cache.scan(file);
		await vi.waitFor(() => expect(reads.heldStats).toHaveLength(1));
		reads.holdStat = false;
		attachWatcher(cache, fakeWatcher().watcher, covers);
		write(root, "src/App.tsx", '<div className="flex-two">');
		reads.heldStats.splice(0).forEach((release) => {
			release();
		});
		await inFlight;

		const next = await cache.scan(file);
		expect(next.ok && [...next.classes]).toContain("flex-two");
	});

	test("does not vouch for a file it does not cover, which is checked on every scan", async () => {
		// A dependency's safelist sits in `node_modules`, or behind a link to a
		// workspace package outside the project: scanned, never watched. Trusted
		// as the rest were, one edit there went unread for the whole session.
		const { root, cache, scan } = project();
		attachWatcher(cache, fakeWatcher().watcher, covers);
		expect(await scan()).toContain("underline");
		await scan();

		write(root, "node_modules/lib/dist/index.js", 'safelist("line-through italic");');
		const classes = await scan();
		expect(classes).toContain("line-through");
		expect(classes).not.toContain("underline");
	});

	test("keeps a file list only while it covers every file the list could gain", async () => {
		const { root, cache, scan } = project();
		const { watcher, emit } = fakeWatcher();
		attachWatcher(cache, watcher, covers);
		await scan();

		// A file added where the watcher looks is not listed until it says so;
		// one added where it does not look is listed at once.
		const added = write(root, "src/New.tsx", '<div className="grid">');
		write(root, "node_modules/lib/dist/more.js", 'safelist("italic");');
		const classes = await scan();
		expect(classes).not.toContain("grid");
		expect(classes).toContain("italic");

		emit("add", added);
		expect(await scan()).toContain("grid");
	});

	test("keeps a file list until it reports a listed file gone", async () => {
		const { root, cache } = project();
		const { watcher, emit } = fakeWatcher();
		attachWatcher(cache, watcher, covers);
		const keep = join(root, "src/App.tsx");
		const gone = write(root, "src/Old.tsx", "export {};");
		const list = async () => (await resolveSourceFilesAsync(SOURCES, root, { cache })).files;
		expect(await list()).toEqual([keep, gone]);

		rmSync(gone);
		expect(await list()).toEqual([keep, gone]);
		emit("unlink", gone);
		expect(await list()).toEqual([keep]);
	});

	test("does not keep a list globbed while it reported a change", async () => {
		// The glob starts at once, so the event below lands while it is in flight:
		// kept, its snapshot from before the event would hide what came after it.
		const { root, cache } = project();
		const { watcher, emit } = fakeWatcher();
		attachWatcher(cache, watcher, covers);
		const first = join(root, "src/App.tsx");
		const list = async () => (await resolveSourceFilesAsync(SOURCES, root, { cache })).files;

		const inFlight = list();
		emit("add", join(root, "src/Elsewhere.tsx"));
		expect(await inFlight).toEqual([first]);

		const added = write(root, "src/New.tsx", "export {};");
		expect(await list()).toEqual([first, added]);
	});

	test("keeps no scan whose read it reported a change under", async () => {
		// A covered file is served without a stat, so a kept stale read stays until
		// the next save, and nothing says so.
		const { root, cache, scan, file } = project();
		const { watcher, emit } = fakeWatcher();
		attachWatcher(cache, watcher, covers);
		await scanOvertaken(cache, file, '<div className="line-through">', () => {
			write(root, "src/App.tsx", '<div className="italic">');
			emit("change", file);
		});
		const classes = await scan(SOURCES);
		expect(classes).toContain("italic");
		expect(classes).not.toContain("line-through");
	});

	test("keeps a host's refresh over a slower read in flight", async () => {
		const { cache, scan, file } = project();
		attachWatcher(cache, fakeWatcher().watcher, covers);
		await scanOvertaken(cache, file, '<div className="line-through">', () => {
			cache.refresh(file, '<div className="italic">');
		});
		const classes = await scan(SOURCES);
		expect(classes).toContain("italic");
		expect(classes).not.toContain("line-through");
	});

	test("lets a host refresh a scan from the text it read, and says whether its classes moved", async () => {
		const { cache, scan, file } = project();
		attachWatcher(cache, fakeWatcher().watcher, covers);
		expect(cache.refresh(file, '<div className="flex">')).toBe(true);
		expect(cache.refresh(file, '<div  className="flex" />')).toBe(false);
		expect(cache.refresh(file, '<div className="flex grid">')).toBe(true);
		// The compile that follows reads the refreshed scan, not the file.
		expect(await scan(SOURCES)).toContain("grid");
	});
});
