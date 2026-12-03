/**
 * What the CLI suites share beyond the engine's test kit (helpers/): the real
 * entry run in process, the banner a crash is said with, and the apps the
 * commands run in.
 *
 * Each of these was written again in two to four suites of this folder — two
 * entry harnesses with their own mocks and the same settle loop, four Vite
 * apps and as many Tailwind ones — so a change to how the entry starts was
 * made in each copy, identically, or not. They live beside the suites that use
 * them, because no suite outside cli/ runs the entry in process or builds one
 * of these apps; the artifact suites, which run the built CLI, take only the
 * fixtures. What a command printed is read off the stdio its context is handed
 * (`captureTerminal`, helpers/console.ts: `out.said()`, `out.printed()`,
 * `out.printedCodes()`); what the entry prints for itself, its help, its
 * version and how a run failed, off the console (`captureConsole`); and, for
 * the built CLI, by `printedOf` (helpers/dist.ts).
 */

import { onTestFinished, vi } from "vitest";
import { join } from "node:path";
import type { StopRequested } from "../../src/cli/build-command.js";
import type { CliContext, ContextParts } from "../../src/cli/context.js";
import type { CommandRunner } from "../../src/cli/package-manager.js";
import { freshImport } from "../helpers/modules.js";
import { repoPath } from "../helpers/repo.js";
import { ACTIVATE, type ProjectFiles, write } from "../helpers/test-project.js";

// --- what a crash says ------------------------------------------------------

/**
 * What a crash is said with, after the prefix and ahead of what was thrown:
 * a bug, and where to report it (`sayFailure`, cli/say.ts). Written out once,
 * for every suite that reads a crash.
 */
export const CRASH_BANNER =
	"[rainbowindex] Internal error: this is a bug in rainbowindex. Report it at https://github.com/rainbowindex/rainbowindex/issues:";

// --- the apps a command runs in ----------------------------------------------

/** The Vite range a fixture app declares: any one `init` accepts. */
const VITE_RANGE = "^7.0.0";

/**
 * A Vite app: its `package.json` declaring Vite, and anything in `manifest`
 * over it, with `files` beside it. With no `files`, the manifest is the whole
 * app: the minimum `init` accepts.
 */
export function viteApp(
	{
		dependencies,
		devDependencies,
	}: {
		readonly dependencies?: Readonly<Record<string, string>>;
		readonly devDependencies?: Readonly<Record<string, string>>;
	} = {},
	files: ProjectFiles = {},
): ProjectFiles {
	return {
		"package.json": JSON.stringify({
			name: "app",
			private: true,
			...(dependencies === undefined ? {} : { dependencies }),
			devDependencies: { vite: VITE_RANGE, ...devDependencies },
		}),
		...files,
	};
}

/** The Tailwind v4 entry the fixtures migrate: one brand colour in `@theme`. */
export const TAILWIND_ENTRY = '@import "tailwindcss";\n\n@theme {\n\t--color-brand: #3366ff;\n}\n';

/** A Tailwind v4 app: `entry` at `src/index.css`, unless `files` puts it elsewhere. */
export function tailwindApp(entry = TAILWIND_ENTRY, files: ProjectFiles = {}): ProjectFiles {
	return {
		"package.json": JSON.stringify({ name: "app", private: true }),
		"src/index.css": entry,
		...files,
	};
}

/** A Vite app with React, its entry importing a stylesheet that activates the engine. */
export const WIRED_VITE_APP: ProjectFiles = viteApp(
	{ dependencies: { react: "^19.0.0" }, devDependencies: { rainbowindex: "^0.7.0" } },
	{
		"src/main.tsx": 'import "./index.css";\n',
		"src/index.css": ACTIVATE,
		"src/App.tsx": '<div className="p-4 flex" />',
	},
);

// --- the commands a run would start -----------------------------------------

/** One command a runner was asked to run: what, with what, and where. */
export interface RecordedRun {
	readonly command: string;
	readonly args: readonly string[];
	readonly cwd: string;
}

/** A runner that records each command in place of running it. */
export interface RecordingRunner extends CommandRunner {
	/** Every command it was asked to run, in order. */
	readonly runs: RecordedRun[];
}

/**
 * A runner that runs nothing and records every command, so a test reads what
 * an install or a scaffold would have been. With `scaffold`, a `create`
 * command (`pnpm create vite …`, `npm create vite@latest …`) also writes
 * `files` into `scaffold.target` under the folder it runs in, as the scaffold
 * it stands for would.
 */
export function recordingRunner({
	scaffold,
}: {
	readonly scaffold?: { readonly target: string; readonly files: ProjectFiles };
} = {}): RecordingRunner {
	const runs: RecordedRun[] = [];
	return {
		runs,
		async run(command, args, cwd) {
			runs.push({ command, args: [...args], cwd });
			if (scaffold !== undefined && args[0] === "create") {
				const app = join(cwd, scaffold.target);
				for (const [rel, content] of Object.entries(scaffold.files)) write(app, rel, content);
			}
		},
	};
}

/** A fetch that never reaches the network: every URL answers 404. Stubbed over the global one. */
export const OFFLINE_FETCH: typeof fetch = async () => new Response(null, { status: 404 });

// --- the real entry, in process ----------------------------------------------

/** The CLI's entry: importing it runs it. */
const ENTRY = repoPath("src/entries/cli.ts");

/** How one run of the entry is set up. */
export interface EntryOptions {
	/** The folder the process runs in: the real one unless given. */
	readonly cwd?: string;
	/** What every context of the run is handed in place of the process's own. */
	readonly parts?: ContextParts;
	/** A context that throws a `TypeError` on first use: a bug inside the command itself. */
	readonly crash?: boolean;
	/** The command's run, in place of the real one: what it was asked to run is the test's to read. */
	readonly run?: (cwd: string, stopRequested?: StopRequested) => Promise<void>;
	/**
	 * Answer once the entry has started the command, not once it has ended: for
	 * a run that waits on a signal the test has yet to send.
	 */
	readonly started?: boolean;
}

/** What one run of the entry left the shell. */
export interface EntryEnding {
	/** Its exit code, as the shell reads it: `0` when nothing set one. */
	readonly exit: number;
}

/**
 * Let the entry's promises settle: it fires `main()` without awaiting it, and
 * its `.catch` runs a tick or two after the command settles. Five turns of
 * the event loop is more than either takes.
 */
export async function settle(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise((turn) => setImmediate(turn));
}

/**
 * The fakes, mocked again for every run: `vi.mock` keeps the module its factory
 * made across a module reset, and a stop made by a module of the last run is
 * not a `DiagnosticError` of this one.
 */
function mockTheProcess(options: EntryOptions, started: { running?: Promise<unknown> }): void {
	if (options.parts !== undefined || options.crash) {
		vi.doMock("../../src/cli/context.js", async (importOriginal) => {
			const actual = await importOriginal<typeof import("../../src/cli/context.js")>();
			return {
				...actual,
				cliContext: (cwd: string, parts: ContextParts = {}): CliContext =>
					options.crash
						? new Proxy({} as CliContext, {
								get() {
									throw new TypeError("The context has no part this run read");
								},
							})
						: actual.cliContext(cwd, { ...options.parts, ...parts }),
			};
		});
	}
	vi.doMock("../../src/cli/args.js", async (importOriginal) => {
		const actual = await importOriginal<typeof import("../../src/cli/args.js")>();
		return {
			...actual,
			parseArgs: (...args: Parameters<typeof actual.parseArgs>) => {
				const line = actual.parseArgs(...args);
				if (line.kind !== "run") return line;
				const run = options.run ?? line.run;
				return {
					...line,
					run: (cwd: string, stopRequested?: StopRequested) => {
						const running = run(cwd, stopRequested);
						started.running = running;
						return running;
					},
				};
			},
		};
	});
}

/**
 * Run the entry on `args` as `rainbowindex …` would, in a module graph of its
 * own (`freshImport`), and answer once it has ended: the command it ran has
 * settled, and the entry has said how. `process.argv` and `process.exitCode`
 * are put back when the test finishes, and the spy on `process.cwd` with the
 * test's own.
 */
export async function runEntry(
	args: readonly string[],
	options: EntryOptions = {},
): Promise<EntryEnding> {
	const { argv, exitCode } = process;
	onTestFinished(() => {
		process.argv = argv;
		process.exitCode = exitCode;
	});
	process.exitCode = undefined;
	if (options.cwd !== undefined) vi.spyOn(process, "cwd").mockReturnValue(options.cwd);
	process.argv = [process.execPath, ENTRY, ...args];
	const started: { running?: Promise<unknown> } = {};
	await freshImport(() => {
		mockTheProcess(options, started);
		return import("../../src/entries/cli.js");
	});
	if (!options.started) await started.running?.catch(() => {});
	await settle();
	return { exit: Number(process.exitCode ?? 0) };
}
