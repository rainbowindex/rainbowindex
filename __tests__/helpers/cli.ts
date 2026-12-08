/**
 * The command line run in process, read the way the CLI reads it.
 *
 * The command table (src/cli/args.ts) is read once here: the list of
 * subcommands is its keys, and a command's options are its own `defaults()`
 * with what the test sets over them, typed per command — so a misspelt option,
 * or one no command takes, does not type-check.
 *
 * A command runs through a context (src/cli/context.ts), and a test hands it
 * one of its own ({@link captureCommands}): what it prints kept, the
 * environment empty unless the test states one, and every install or scaffold
 * recorded rather than run ({@link recordingRunner}). The whole binary — the
 * help, the version, the code a run exits with — runs through `main`
 * ({@link runCli}). `build`'s compile alone, what it built and what it said,
 * is {@link buildIn}.
 */

import { join } from "node:path";
import { type Invocation, parseArgs } from "../../src/cli/args.js";
import { type BuildOptions, type BuildResult, buildCSS } from "../../src/cli/build.js";
import type { StopRequested } from "../../src/cli/build-command.js";
import { type CommandOptions, COMMANDS, type Subcommand } from "../../src/cli/commands.js";
import { type CliContext, type ContextParts, cliContext } from "../../src/cli/context.js";
import { main } from "../../src/cli/main.js";
import type { CommandRunner } from "../../src/cli/package-manager.js";
import { type CapturedTerminal, captureTerminal } from "./console.js";
import { type Hearing, hearing } from "./diagnostics.js";
import { type ProjectFiles, write } from "./test-project.js";

/** Every subcommand the parser accepts, in the table's order. */
export const SUBCOMMANDS: readonly Subcommand[] = Object.keys(COMMANDS) as Subcommand[];

/** The options `command` runs with: what the parser starts from, and `extra` over it. */
export function optionsFor<K extends Subcommand>(
	command: K,
	extra: Partial<CommandOptions[K]> = {},
): CommandOptions[K] {
	const defaults: CommandOptions[K] = COMMANDS[command].defaults();
	return { ...defaults, ...extra };
}

/** What the command line parses to, for a case that expects a command rather than an early exit. */
export function parsed(argv: readonly string[]): Invocation {
	const line = parseArgs(argv);
	if (line.kind !== "run") throw new Error(`${argv.join(" ")} asks for ${line.kind}`);
	return line;
}

// ---------------------------------------------------------------------------
// The commands a run would start
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// A command, in process
// ---------------------------------------------------------------------------

/** How one in-process run is set up beyond its command line. */
export interface CommandRunOptions {
	/** Parts over the capture's own, for this run. */
	readonly parts?: ContextParts;
	/** When a `--watch` stops; never, unless given. */
	readonly stop?: StopRequested;
}

/** A {@link CapturedTerminal} that commands print into, and the contexts and runs that print there. */
export interface CommandCapture extends CapturedTerminal {
	/** The context a command runs with in `root`, printing into this capture. */
	contextIn(root: string, parts?: ContextParts): CliContext;
	/** Run what `argv` parses to in `root`, as the command line runs it, printing into this capture. */
	run(root: string, argv: readonly string[], options?: CommandRunOptions): Promise<void>;
}

/**
 * A capture for every test of the block it is called in, as
 * {@link captureTerminal} is, and the commands that print into it. Each
 * context is hermetic: the environment is `{}` unless a part states one, and
 * installs go to a fresh {@link recordingRunner} unless a part hands one in —
 * `defaults` for every run, `parts` for one. What the run prints is read off
 * the capture, so a stop is read as `rejects.toThrow(throwsDiagnostic(…))`.
 *
 *     const cli = captureCommands();
 *     await cli.run(root, ["generate-tokens", "--css", "app.css"]);
 *     expect(cli.printedCodes()).toEqual([]);
 */
export function captureCommands(defaults: ContextParts = {}): CommandCapture {
	const out = captureTerminal();
	const contextIn = (root: string, parts: ContextParts = {}): CliContext =>
		cliContext(root, { env: {}, runner: recordingRunner(), ...defaults, ...parts, stdio: out });
	return Object.assign(out, {
		contextIn,
		run: (root: string, argv: readonly string[], { parts, stop }: CommandRunOptions = {}) =>
			parsed(argv).run(contextIn(root, parts), stop),
	});
}

/**
 * Run `argv` in `root` as the binary does (`main`, src/cli/main.ts) — the
 * help, the version, a command, and what a failure ends the run with — and
 * answer the code the process would exit with: 0, 1 for a stop, 70 for a bug.
 * The run is the process's own: it prints to the console (`captureConsole`,
 * helpers/console.ts), reads the process's environment and runs installs, so
 * a command that installs or scaffolds runs through {@link captureCommands},
 * or hands `main` that capture's context, `contextIn`: then the command
 * prints into the capture and installs nothing, and the failure a run ends
 * with is still the console's. A `--watch` stops once `signal` resolves.
 *
 *     const cli = captureCommands();
 *     expect(await runCli(argv, root, undefined, cli.contextIn)).toBe(0);
 */
export function runCli(
	argv: readonly string[],
	root: string,
	signal?: StopRequested,
	contextIn?: (cwd: string) => CliContext,
): Promise<number> {
	return main(argv, root, signal, contextIn);
}

/**
 * `build`'s compile in `cwd` (`buildCSS`, src/cli/build.ts), with `extra` over
 * the parser's defaults: what it built, and what it said.
 *
 *     const { value, codes } = await buildIn(root, { cssFile: "src/app.css" });
 */
export function buildIn(
	cwd: string,
	extra: Partial<BuildOptions> = {},
): Promise<Hearing<BuildResult>> {
	return hearing((report) => buildCSS(optionsFor("build", extra), cliContext(cwd, { report })));
}
