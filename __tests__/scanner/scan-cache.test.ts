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
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
	attachWatcher,
	type FileScanResult,
	type FileWatcher,
	inIgnoredFolder,
	ScanCache,
	type ScanFiles,
	type ScanPlan,
} from "../../src/scanner/scan-cache.js";
import { MAX_FILE_SIZE } from "../../src/scanner/read-source.js";
import { globSource, resolveSourceFilesAsync } from "../../src/scanner/sources.js";
import type { SourceDirective } from "../../src/theme/resolved-theme.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { rewrite, testProject, write } from "../helpers/fs/test-project.js";
import { scanProject } from "./project-scan.js";
import { rows } from "../helpers/kit/rows.js";

const SOURCES: SourceDirective[] = [globSource("src/**/*.tsx")];

/**
 * Node's reads, any one of which a test can hold in flight to move the file
 * under it: what a cache made with {@link HeldFiles.fs} scans through, and
 * Node's own until {@link HeldFiles.inFlight} holds one.
 */
interface HeldFiles {
	readonly fs: ScanFiles;
	/**
	 * Start `scan` with the next `kind` it makes held, wait until that one is
	 * in flight, and answer its landing: a held `stat()` then answers what it
	 * found when it was taken, and a held read answers `text`. The landing
	 * resolves once the scan has.
	 */
	inFlight(
		kind: keyof ScanFiles,
		scan: () => Promise<unknown>,
	): Promise<(text?: string) => Promise<void>>;
}

function heldFiles(): HeldFiles {
	let holding: keyof ScanFiles | null = null;
	const held: Array<(text?: string) => void> = [];
	const fs: ScanFiles = {
		async stat(path) {
			// Taken when asked, so what it answers predates what the test does
			// while it is held.
			const taken = stat(path);
			if (holding === "stat") await new Promise<void>((land) => held.push(() => land()));
			return taken;
		},
		readFile(path, encoding) {
			if (holding !== "readFile") return readFile(path, encoding);
			return new Promise<string>((land) => held.push((text = "") => land(text)));
		},
	};
	return {
		fs,
		async inFlight(kind, scan) {
			holding = kind;
			const running = scan();
			await vi.waitFor(() => expect(held).toHaveLength(1));
			holding = null;
			return async (text) => {
				for (const land of held.splice(0)) land(text);
				await running;
			};
		},
	};
}

/** Scan `file` through `cache` with its read held at the text it found, and let `overtake` happen before it lands. */
async function scanOvertaken(
	cache: ScanCache,
	files: HeldFiles,
	file: string,
	text: string,
	overtake: () => void,
): Promise<void> {
	const land = await files.inFlight("readFile", () => cache.scan(file));
	overtake();
	await land(text);
}

describe("a file's scan", () => {
	test("is the same on a second scan of unchanged files", async () => {
		const root = testProject({
			"src/A.tsx": '<div className="flex items-center">',
			"src/B.tsx": '<div className="underline">',
		});
		const first = await scanProject(root, SOURCES);
		const second = await scanProject(root, SOURCES);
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
		await scanProject(root, SOURCES);
		// Same byte length, restored mtime: the cache serves the old result
		// without re-reading. This fails if the cache stops being consulted.
		write(root, "src/A.tsx", '<div className="flex-two">');
		utimesSync(file, pinned, pinned);
		const { classes } = await scanProject(root, SOURCES);
		expect(classes).toContain("flex-one");
		expect(classes).not.toContain("flex-two");
	});

	test("is read again when the file changes, and a sibling keeps its own", async () => {
		const root = testProject({
			"src/A.tsx": '<div className="old-class">',
			"src/B.tsx": '<div className="sibling-class">',
		});
		expect((await scanProject(root, SOURCES)).classes).toContain("old-class");
		// A different size and a fresh mtime invalidate the entry.
		write(root, "src/A.tsx", '<div className="brand-new-class">');
		const { classes } = await scanProject(root, SOURCES);
		expect(classes).toContain("brand-new-class");
		expect(classes).not.toContain("old-class");
		expect(classes).toContain("sibling-class");
	});

	test("is read again for a same-size edit with a newer mtime", async () => {
		const root = testProject();
		write(root, "src/A.tsx", '<div className="flex-one">');
		expect((await scanProject(root, SOURCES)).classes).toContain("flex-one");
		// Same byte length, mtime bumped: kills a cache that compares size alone
		// (the common editor-save case).
		rewrite(root, "src/A.tsx", '<div className="flex-two">');
		const { classes } = await scanProject(root, SOURCES);
		expect(classes).toContain("flex-two");
		expect(classes).not.toContain("flex-one");
	});

	test("replays what reading the file raised", async () => {
		const root = testProject({ "src/A.tsx": '<div className="hover:{p-1 p-2}">\n' });
		const first = withCode(await scanProject(root, SOURCES), "RI-1413");
		expect(first.length).toBeGreaterThan(0);
		expect(withCode(await scanProject(root, SOURCES), "RI-1413")).toEqual(first);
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
				const first = await scanProject(root, SOURCES);
				expect(withCode(first, "RI-1403")).toEqual([expect.stringContaining("Unreadable.tsx")]);
			} finally {
				chmodSync(file, 0o644);
			}
			const second = await scanProject(root, SOURCES);
			expect(second.classes).toContain("recovered-class");
			expect(second.codes).not.toContain("RI-1403");
		},
	);

	test("is kept as a failure when the file is too large (RI-1405), and replayed", async () => {
		const root = testProject({ "src/big.tsx": "x".repeat(MAX_FILE_SIZE + 1) });
		expect((await scanProject(root, SOURCES)).codes).toEqual(["RI-1405"]);
		expect((await scanProject(root, SOURCES)).codes).toEqual(["RI-1405"]);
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
		const scan = async () => (await scanProject(root, SOURCES)).classes;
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

	/**
	 * A project file the watcher covers, and a dependency's it does not, and the
	 * globs naming both: scanned through a cache of its own, whose reads the
	 * test can hold ({@link heldFiles}).
	 */
	function project() {
		const root = testProject({
			"src/App.tsx": '<div className="flex">',
			"node_modules/lib/dist/index.js": 'safelist("underline");',
		});
		const sources: SourceDirective[] = [...SOURCES, globSource("node_modules/lib/dist/**/*.js")];
		const files = heldFiles();
		const cache = new ScanCache({ fs: files.fs });
		const scan = async (only = sources) => (await scanProject(root, only, { cache })).classes;
		return { root, cache, files, scan, file: join(root, "src/App.tsx") };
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
		const { root, cache, files, file } = project();
		const pinned = new Date(Math.floor(Date.now() / 1000) * 1000);
		write(root, "src/App.tsx", '<div className="flex-one">');
		utimesSync(file, pinned, pinned);
		expect((await cache.scan(file)).ok).toBe(true);

		const land = await files.inFlight("stat", () => cache.scan(file));
		attachWatcher(cache, fakeWatcher().watcher, covers);
		write(root, "src/App.tsx", '<div className="flex-two">');
		await land();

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
		const { root, cache, files, scan, file } = project();
		const { watcher, emit } = fakeWatcher();
		attachWatcher(cache, watcher, covers);
		await scanOvertaken(cache, files, file, '<div className="line-through">', () => {
			write(root, "src/App.tsx", '<div className="italic">');
			emit("change", file);
		});
		const classes = await scan(SOURCES);
		expect(classes).toContain("italic");
		expect(classes).not.toContain("line-through");
	});

	test("keeps a host's refresh over a slower read in flight", async () => {
		const { cache, files, scan, file } = project();
		attachWatcher(cache, fakeWatcher().watcher, covers);
		await scanOvertaken(cache, files, file, '<div className="line-through">', () => {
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

describe("a folder no watcher reports", () => {
	const root = join("/", "app");

	rows(
		(
			[
				["src/App.tsx", [], false],
				["node_modules/lib/index.js", [], true],
				["src/.cache/a.js", [], true],
				["../other/a.js", [], true],
				["test-results/a.js", [], false],
				["test-results/a.js", ["test-results"], true],
			] as const
		).map(
			([path, extra, ignored]) =>
				[`${path}, past ${JSON.stringify(extra)}: ${ignored}`, { path, extra, ignored }] as const,
		),
		(_case, { path, extra, ignored }) => {
			expect(inIgnoredFolder(root, join(root, path), extra)).toBe(ignored);
		},
	);
});
