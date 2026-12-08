/**
 * One run of the CLI: a command line read and run to its end in a folder, and
 * the code the process exits with — 0 once it has ended, 1 for a stop and 70
 * for a bug (cli/say.ts, docs/cli.md#exit-codes). Whatever went wrong is said
 * here, once the command and its context are done, so a run never rejects.
 *
 * The binary (entries/cli.ts) hands it the process's arguments and folder and
 * sets the code it answers; a caller of its own hands its own, the signal that
 * stops a `--watch`, and the context the command runs with.
 */

import { VERSION } from "../runtime.js";
import { parseArgs } from "./args.js";
import type { StopRequested } from "./build-command.js";
import { type CliContext, cliContext } from "./context.js";
import { printHelp } from "./help.js";
import { printFailure } from "./say.js";

/**
 * Run `argv` in `cwd` and answer the exit code. A `--watch` stops once `signal`
 * resolves; without one it stops on the process's own SIGINT or SIGTERM, and
 * then the process ends as soon as the watch has closed: a build still in
 * flight once a `--watch` has waited for it holds nothing worth holding the
 * process open for.
 *
 * The command runs with `contextIn(cwd)`: the process's own context unless a
 * caller hands in a context of its own — a test's, printing where it reads.
 */
export async function main(
	argv: readonly string[],
	cwd: string,
	signal?: StopRequested,
	contextIn: (cwd: string) => CliContext = cliContext,
): Promise<number> {
	try {
		const line = parseArgs(argv);
		if (line.kind === "version") {
			console.log(VERSION);
			return 0;
		}
		if (line.kind === "help") {
			printHelp(line.subcommand);
			return 0;
		}
		let signalled = false;
		const processSignal = async (): Promise<void> => {
			await aSignal();
			signalled = true;
		};
		await line.run(contextIn(cwd), signal ?? processSignal);
		if (signalled) process.exit(0);
		return 0;
	} catch (err) {
		return printFailure(err);
	}
}

/**
 * SIGINT or SIGTERM. Listening starts when a command asks, as a `--watch` does: a
 * command that runs to its end keeps what those signals do by default, or Ctrl-C
 * would stop nothing.
 */
function aSignal(): Promise<void> {
	return new Promise((heard) => {
		const stop = (): void => {
			process.off("SIGINT", stop);
			process.off("SIGTERM", stop);
			heard();
		};
		process.on("SIGINT", stop);
		process.on("SIGTERM", stop);
	});
}
