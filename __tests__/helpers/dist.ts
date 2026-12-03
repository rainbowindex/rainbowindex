/**
 * The built package, the way a consumer reaches it: the CLI run as its `bin`
 * runs, by `node` on `dist/cli.mjs`, and a project with this checkout installed
 * under `node_modules`, so a bare `rainbowindex/…` specifier resolves through
 * the package's own `exports` map to `dist/`.
 *
 * Only the artifacts suite (`pnpm test:artifacts`, which builds first) runs
 * the CLI. The installed checkout ({@link linkedConsumer}) is every suite's
 * that needs a bare specifier to resolve, and what that specifier reaches is
 * `dist/`, which `pnpm test` does not build: so a unit suite that reaches it —
 * `integrations/unplugin`, `vite-hmr` and `vite-css-modules` — runs under
 * {@link describeOnBuild}, which says when the build it would stand on is not
 * there. Everything else runs against `src/`.
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, type TestOptions } from "vitest";
import { printedMessages } from "./console.js";
import { REPO_ROOT, repoPath, sourceFiles } from "./repo.js";
import { type ProjectFiles, type TestProjectOptions, testProject } from "./test-project.js";

/** The built CLI, as the package's `bin` names it. */
export const DIST_CLI = repoPath("dist/cli.mjs");

/** How one run of the built CLI ended. */
export interface DistRun {
	readonly status: number | null;
	readonly stdout: string;
	readonly stderr: string;
}

/** Run `rainbowindex <args>` in `cwd` to its end, and answer how it ended. */
export function runDistStatus(
	cwd: string,
	args: readonly string[],
	{ timeout = 30_000 }: { timeout?: number } = {},
): DistRun {
	const run = spawnSync(process.execPath, [DIST_CLI, ...args], {
		cwd,
		encoding: "utf8",
		timeout,
	});
	if (run.error !== undefined) throw run.error;
	return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/**
 * The messages a run of the built CLI printed, from the stderr it captured
 * whole: read as an in-process command's are (`CapturedConsole.printed`).
 */
export const printedOf = (stderr: string): string[] =>
	printedMessages(stderr.trimEnd().split("\n"));

/**
 * Run `rainbowindex <args>` in `cwd` and answer its stdout; a run that exits
 * other than 0 throws, with what it printed to stderr.
 */
export function runDist(
	cwd: string,
	args: readonly string[],
	options: { timeout?: number } = {},
): string {
	const { status, stdout, stderr } = runDistStatus(cwd, args, options);
	if (status !== 0) {
		throw new Error(`rainbowindex ${args.join(" ")} exited with ${status}:\n${stderr}`);
	}
	return stdout;
}

/** Start `rainbowindex <args>` in `cwd` and leave it running, for a command that does not end (`--watch`). */
export function spawnDist(cwd: string, args: readonly string[]): ChildProcess {
	return spawn(process.execPath, [DIST_CLI, ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
}

/**
 * A project with `files`, and this package installed in it as `pnpm add
 * rainbowindex` leaves it: `node_modules/rainbowindex` a link to the checkout,
 * which Node resolves through to the package's `exports`. Without the link a
 * bare specifier resolves to nothing, and a test of one proves nothing. Scoped
 * as {@link testProject} is, `options` included: made in a test, it is that
 * test's own.
 */
export function linkedConsumer(files: ProjectFiles = {}, options: TestProjectOptions = {}): string {
	const root = testProject(files, options);
	mkdirSync(join(root, "node_modules"), { recursive: true });
	symlinkSync(REPO_ROOT, join(root, "node_modules/rainbowindex"), "junction");
	return root;
}

/** What of the built package a suite stands on. */
export interface BuiltReads {
	/** The files under `dist/` the suite reaches, by their path in the checkout. */
	readonly reads: readonly string[];
	/**
	 * Whether the suite runs them. A build older than a module under `src/`
	 * then holds the checkout's edit to the last build's code: the producer
	 * under test against a consumer nobody rebuilt.
	 */
	readonly current?: boolean;
}

/** Why `dist/` cannot stand for the checkout as `built` reads it, or null when it can. */
function unbuilt({ reads, current = false }: BuiltReads): string | null {
	const missing = reads.filter((file) => !existsSync(repoPath(file)));
	if (missing.length > 0) return `${missing.join(", ")} not built — run pnpm build`;
	if (!current) return null;
	const builtAt = Math.min(...reads.map((file) => statSync(repoPath(file)).mtimeMs));
	const newer = sourceFiles().find((file) => statSync(repoPath(file)).mtimeMs > builtAt);
	return newer === undefined ? null : `dist/ is older than ${newer} — run pnpm build`;
}

/** A `describe`, with or without options. */
interface Describe {
	(name: string, body: () => void): void;
	(name: string, options: TestOptions, body: () => void): void;
}

/**
 * The `describe` of a suite that stands on the built package, which `pnpm
 * test` does not build. Where the files it reads are not built — or, for a
 * suite that runs them, are older than a module under `src/` — the suite is skipped under a
 * name that says so and what to run, rather than passing or failing on a build
 * it never made.
 *
 *     const describeBuilt = describeOnBuild({ reads: ["dist/index.mjs"], current: true });
 *     describeBuilt("rainbowindex/rollup", () => { … });
 */
export function describeOnBuild(built: BuiltReads): Describe {
	const why = unbuilt(built);
	return (name: string, ...rest: [() => void] | [TestOptions, () => void]) => {
		const [options, body] = rest.length === 1 ? [{}, rest[0]] : rest;
		describe.skipIf(why !== null)(why === null ? name : `${name} (skipped: ${why})`, options, body);
	};
}
