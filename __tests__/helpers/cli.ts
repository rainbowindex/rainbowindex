/**
 * The command table (src/cli/args.ts), read the way the CLI reads it, for the
 * suites that run a command in process.
 *
 * Each suite wrote out the list of subcommands and the options a command runs
 * with by hand, as one loose shape for every command — so a misspelt option, or
 * one no command takes, type-checked and ran. Both come from `COMMANDS` here:
 * the list is its keys, and a command's options are its own `defaults()` with
 * what the test sets over them, typed per command.
 */

import { type Invocation, parseArgs } from "../../src/cli/args.js";
import { type CommandOptions, COMMANDS, type Subcommand } from "../../src/cli/commands.js";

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
export function parsed(argv: string[]): Invocation {
	const line = parseArgs(argv);
	if (line.kind !== "run") throw new Error(`${argv.join(" ")} asks for ${line.kind}`);
	return line;
}

/**
 * The messages among the lines a command wrote to stderr, read where the
 * console capture reads them (console.ts): a suite that holds a capture asks it
 * (`out.printed()`), and one that holds bare lines calls this.
 */
export { printedMessages } from "./console.js";
