/**
 * The command line read: the subcommand it names and that command's options,
 * from the command table (cli/commands.ts), ready to run.
 *
 * Every command runs through the step here: its flags read once, every path one
 * names for it to write to held to the project, then the command's own run. Which
 * commands write through a plan, and which two do not, is at the top of
 * cli/plan.ts.
 */

import { stop } from "../diagnostics.js";
import type { StopRequested } from "./build-command.js";
import {
	COMMANDS,
	type CommandOptions,
	type CommandSpec,
	DEFAULT_COMMAND,
	SPECS,
	type Subcommand,
} from "./commands.js";
import { type CliContext, cliContext } from "./context.js";
import { GLOBAL_FLAGS } from "./flags.js";

/** Flag name → takes-a-value, unioned over every command. Value tokens must be
 *  skipped identically whether or not the flag is valid for the resolved
 *  command, so the command pre-scan and the "known under another command"
 *  error share this one map. */
const FLAG_TAKES_VALUE = new Map<string, boolean>();
for (const spec of SPECS.flatMap(([, command]) => command.flags)) {
	for (const name of spec.names) {
		FLAG_TAKES_VALUE.set(name, spec.valueName !== undefined);
	}
}

function asSubcommand(token: string): Subcommand | null {
	return Object.hasOwn(COMMANDS, token) ? (token as Subcommand) : null;
}

/**
 * A command, read off the command line with its options, ready to run: one
 * {@link Invocation} per command, so asking which command it is says which
 * options it holds.
 */
export interface InvocationOf<K extends Subcommand> {
	readonly kind: "run";
	readonly command: K;
	readonly options: CommandOptions[K];
	/**
	 * Runs the command in `cwd`, with the context of the process there (cli/context.ts),
	 * to its end: a `--watch` ends once `stopRequested` resolves, which is never
	 * unless a caller says otherwise. Every path a flag names for the command to
	 * write to is held to the project first.
	 */
	run(cwd: string, stopRequested?: StopRequested): Promise<void>;
	/**
	 * {@link run}, in the folder `context` is for and with `context` in place of
	 * the process's own: for a caller that hands in parts of its own, as a test
	 * hands in the stdio it reads back.
	 */
	runWith(context: CliContext, stopRequested?: StopRequested): Promise<void>;
}

/** A command, read off the command line: `command` narrows `options` to that command's. */
export type Invocation = { [K in Subcommand]: InvocationOf<K> }[Subcommand];

/** What a command line asks for: the version, a help screen, or a command. */
export type CommandLine =
	| { readonly kind: "version" }
	| { readonly kind: "help"; readonly subcommand?: Subcommand }
	| Invocation;

const NEVER: StopRequested = () => new Promise(() => {});

/**
 * Read the command line. One that cannot be read stops here, with RI-1621, before
 * anything runs.
 */
export function parseArgs(argv: string[]): CommandLine {
	// No arguments at all asks what the binary does.
	if (argv.length === 0) return { kind: "help" };
	// Resolve the command up front from the first non-flag token so flags may
	// appear on either side of the keyword. A keyword after a positional is a
	// positional for every command: `rainbowindex "src/**" generate-types` scans
	// a file literally named generate-types instead of silently switching
	// commands.
	let command: Subcommand = DEFAULT_COMMAND;
	let keywordIndex = -1;
	for (let j = 0; j < argv.length; j++) {
		const token = argv[j];
		if (token.startsWith("-")) {
			if (FLAG_TAKES_VALUE.get(token)) j++;
			continue;
		}
		const named = asSubcommand(token);
		if (named) {
			command = named;
			keywordIndex = j;
		}
		break;
	}

	return invoke(command, keywordIndex, argv);
}

/** The options `argv` gives `command`, the keyword at `keywordIndex` aside. */
function invoke<K extends Subcommand>(
	command: K,
	keywordIndex: number,
	argv: string[],
): CommandLine {
	const spec: CommandSpec<CommandOptions[K]> = COMMANDS[command];
	const opts = spec.defaults();
	for (let i = 0; i < argv.length; i++) {
		if (i === keywordIndex) continue;
		const arg = argv[i];
		const asks = GLOBAL_FLAGS.find((flag) => flag.names.includes(arg))?.asks;
		if (asks === "version") return { kind: "version" };
		if (asks === "help") {
			// A keyword after the flag was never reached, so `--help build` keeps
			// the global help while `build --help` shows build-specific help.
			return {
				kind: "help",
				subcommand: keywordIndex !== -1 && keywordIndex < i ? command : undefined,
			};
		}
		if (arg.startsWith("-")) {
			const flag = spec.flags.find((f) => f.names.includes(arg));
			if (flag) {
				if (flag.valueName !== undefined && i + 1 >= argv.length) {
					throw stop("RI-1621", `Missing value for ${arg}.`);
				}
				const value = flag.valueName === undefined ? "" : argv[++i];
				flag.take(opts, value);
				continue;
			}
			if (FLAG_TAKES_VALUE.has(arg)) {
				// Valid flag for a different command — error rather than silently
				// ignore it (e.g. `preload-fonts --watch` would be a no-op watcher).
				throw stop(
					"RI-1621",
					`"${arg}" isn't supported by ${command}. Run rainbowindex ${command} --help for usage.`,
				);
			}
			throw stop("RI-1621", `Unknown option "${arg}". Run rainbowindex --help for usage.`);
		}
		if (!spec.positional(opts, arg)) {
			throw stop("RI-1621", `Unexpected extra argument "${arg}" for ${command}.`);
		}
	}
	spec.validate?.(opts);
	const runWith = async (context: CliContext, stopRequested = NEVER): Promise<void> => {
		await spec.run(heldToProject(spec, opts, context.cwd), context, stopRequested);
	};
	const invocation: InvocationOf<K> = {
		kind: "run",
		command,
		options: opts,
		run: (cwd, stopRequested) => runWith(cliContext(cwd), stopRequested),
		runWith,
	};
	// One member of the union for every `K`, which the checker cannot see of a
	// type parameter: it does not distribute `K` over `Subcommand` here.
	return invocation as Invocation;
}

/**
 * `opts` with every path a flag names held to the project and made absolute,
 * before anything is read or planned: read from the folder the command runs in,
 * or from the one it names (`pathsFrom`).
 */
function heldToProject<O>(spec: CommandSpec<O>, opts: O, cwd: string): O {
	const root = spec.pathsFrom?.(opts, cwd) ?? cwd;
	const held = { ...opts };
	for (const flag of spec.flags) flag.hold?.(held, root);
	return held;
}
