/** `rainbowindex --watch`: the watcher, and what it does with a change. */

import { existsSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { errorMessage } from "../io.js";
import { UNWALKED_FOLDERS } from "../project/css-entry.js";
import { attachWatcher, scanCacheFor } from "../scanner/scan-cache.js";
import type { BuildOptions, BuildResult } from "./build.js";
import { buildAndSay, buildAndWrite } from "./build-command.js";
import type { CliContext } from "./context.js";
import { rebuildLoop } from "./rebuild-loop.js";
import { sayFailure } from "./say.js";

/** A running `--watch`. */
export interface WatchSession {
	/** Stop: wait for the build in flight, five seconds at most, then close the watcher. */
	close(): Promise<void>;
}

/**
 * Whether a path under the project can change the output, as far as the
 * watcher can tell without the build's globs: not inside `node_modules`, a
 * hidden folder such as `.git`, or a folder every scan excludes at the root —
 * the ones no walk of the project enters (project/css-entry.ts), which is where
 * the scanner's own excludes come from too (scanner/sources.ts). A path outside
 * the project starts with `..`, a hidden folder by this test.
 *
 * Deliberately an over-approximation. The build globs again on every run, so a
 * rebuild for a file no pattern names costs a build and changes nothing, while
 * a missed event is a stale stylesheet.
 */
function holdsSources(root: string, path: string): boolean {
	const segments = relative(root, path).split(sep);
	return (
		!UNWALKED_FOLDERS.has(segments[0]) &&
		!segments.some((segment) => segment === "node_modules" || segment.startsWith("."))
	);
}

/**
 * Build once, then rebuild whenever something the output depends on changes.
 * Returns the session, for `runBuild` (cli/build-command.ts) to close, and a test.
 *
 * chokidar watches paths, not globs — it dropped glob support in v4 — so this
 * watches the project folder itself and lets the build decide what a change
 * means, which is the bargain the Vite plugin makes with Vite's watcher. The CSS
 * entry and every file it imports are watched by path on top of that, wherever
 * they live: a theme in a workspace package or `node_modules` changes the
 * output as surely as a component does. So is every config file an alias was
 * read through — a monorepo's `tsconfig.base.json` above the project, the one
 * SvelteKit generates in `.svelte-kit/` — because remapping an alias changes
 * which file an `@import` opens. One that is not there yet is seen where the
 * folder watch sees it, inside the project.
 */
export async function watchMode(
	opts: BuildOptions,
	context: CliContext,
	outputFile: string,
): Promise<WatchSession> {
	const { cwd } = context;
	const shown = context.show(outputFile);

	const initialBuild = await buildAndSay(opts, context, outputFile);

	let chokidar: typeof import("chokidar");
	try {
		chokidar = await import("chokidar");
	} catch (err) {
		// A dependency the package ships could not load: an installation that
		// is broken, not a project that is, so it ends as a failure, with its cause.
		throw new Error(
			`Watch mode couldn't load "chokidar" (a bundled dependency): ${errorMessage(err)}`,
			{ cause: err },
		);
	}

	/**
	 * The entry, its imports and the configs its aliases were read through, as
	 * absolute paths. Only grows: a stale one costs a spare rebuild.
	 */
	const stylesheets = new Set<string>();
	/** What this watcher reports: the project's sources, and every stylesheet the build read. */
	const watches = (file: string): boolean =>
		stylesheets.has(file) || (file !== outputFile && holdsSources(cwd, file));
	const watcher = chokidar.watch(cwd, {
		ignored: (path: string) => !watches(resolve(path)),
		ignoreInitial: true,
		awaitWriteFinish: { stabilityThreshold: 50 },
	});
	const watchStylesheets = ({ restsOn }: BuildResult) => {
		for (const file of restsOn.filter((path) => existsSync(path))) {
			if (stylesheets.has(file)) continue;
			stylesheets.add(file);
			watcher.add(file);
		}
	};
	watchStylesheets(initialBuild);

	const MAX_FULL_ERRORS = 5;
	/** Builds that failed in a row: past the limit, each one says itself in a line. */
	let failures = 0;

	/**
	 * One rebuild, its warnings said afresh, and every failure said here, so it
	 * never rejects. A run of failures shortens what each failure says rather than
	 * skipping a save, because the save that is skipped may be the one that fixes it.
	 */
	const rebuild = async (): Promise<void> => {
		const out = context.terminal();
		try {
			const result = await buildAndWrite(opts, context.speaking(out), outputFile);
			out.say(`Rebuilt: ${shown}`);
			failures = 0;
			watchStylesheets(result);
		} catch (err) {
			failures++;
			// A stop is said the way the one-shot build says it, with its page, and a
			// bug as a bug, with its stack — under the line that says a rebuild failed.
			if (failures <= MAX_FULL_ERRORS) {
				out.problem("Build error:");
				sayFailure(err, out);
			} else out.problem(`Build error: ${errorMessage(err)}`);
			if (failures === MAX_FULL_ERRORS) {
				out.problem(
					`${MAX_FULL_ERRORS} builds in a row failed, so each further failure is one line until a build succeeds.`,
				);
			}
		}
	};
	const loop = rebuildLoop(rebuild);

	// This watcher is what lets the scanner keep its file list and trust a kept
	// scan without a stat — the bargain the Vite plugin makes — for exactly the
	// files it reports on. A dependency's safelist in `node_modules`, or behind a
	// link to a workspace package, is scanned but not watched, so the scanner
	// checks it on every rebuild as a one-shot build would.
	const detach = attachWatcher(scanCacheFor(cwd), watcher, watches);
	watcher.on("change", loop.changed);
	watcher.on("add", loop.changed);
	watcher.on("unlink", loop.changed);
	watcher.on("error", (err: unknown) => {
		context.out.problem("Watcher error:", err);
	});

	// Resolved once the first crawl is done, so a file the crawl found is part of
	// the starting state and not reported as added. (The OS can take a moment
	// longer to start delivering events, which only a test is fast enough to see.)
	await new Promise<void>((ready) => watcher.once("ready", ready));

	let closing: Promise<void> | undefined;
	const close = (): Promise<void> => {
		closing ??= (async () => {
			await loop.close();
			detach();
			await watcher.close();
		})();
		return closing;
	};

	return { close };
}
