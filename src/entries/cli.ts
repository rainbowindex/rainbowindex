#!/usr/bin/env node

import { parseArgs } from "../cli/args.js";
import { printHelp } from "../cli/help.js";
import { printFailure } from "../cli/say.js";
import { VERSION } from "../runtime.js";

async function main(): Promise<void> {
	const line = parseArgs(process.argv.slice(2));
	if (line.kind === "version") {
		console.log(VERSION);
		return;
	}
	if (line.kind === "help") {
		printHelp(line.subcommand);
		return;
	}
	let signalled = false;
	await line.run(process.cwd(), async () => {
		await aSignal();
		signalled = true;
	});
	// A build still in flight once a `--watch` has waited for it holds nothing worth
	// holding the process open for.
	if (signalled) process.exit(0);
}

/**
 * SIGINT or SIGTERM. Listening starts when a command asks, as a `--watch` does: a
 * command that runs to its end keeps what those signals do by default, or Ctrl-C
 * would stop nothing. The binary hands it to the command, so a caller that runs
 * a command in its own process decides for itself what stops it.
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

// A stop exits 1 and a bug 70 (cli/say.ts): the code says which it was.
void main().catch((err: unknown) => {
	process.exitCode = printFailure(err);
});
