/**
 * The CLI's voice: what a command says, in the two tenses a plan is said in,
 * where a diagnostic is printed, and how a run that fails ends.
 *
 * The `[rainbowindex] ` prefix lives here and nowhere else, so every line the
 * CLI prints about itself starts the same way. Everything a command prints goes
 * out through its context's {@link Terminal} (cli/context.ts): a coded
 * diagnostic — a compile's warnings, a plan's coded lines, a stop — said once,
 * on stderr, with the page that explains its code linked once, whichever
 * command said it; and every other line, to stdout or stderr. Only what runs
 * before a context exists, the help and the version, prints for itself.
 */

import { type Diagnostic, DiagnosticError, diagnostic } from "../diagnostics.js";
import { errorMessage } from "../io.js";
import type { Report } from "../report.js";

/** The prefix on every line the CLI says about itself. */
export const PREFIX = "[rainbowindex] ";

/** A line in the two tenses a plan is said in: what was done, and what a dry run would do. */
export interface Line {
	readonly done: string;
	readonly planned: string;
}

/**
 * What a plan says: a {@link Line}, to stdout, or a diagnostic, the same in both
 * tenses, through the command's {@link terminal}.
 */
export type Said = Line | { readonly diagnostic: Diagnostic };

/** A line the same in both tenses, as given. */
export function plain(line: string): Line {
	return { done: line, planned: line };
}

/** A line the same in both tenses, prefixed. */
export function say(line: string): Line {
	return plain(`${PREFIX}${line}`);
}

/**
 * A line in both tenses, prefixed: `past` is what was done to `rest`, and
 * `infinitive` what would be — `tell("Created", "create", shown)` is
 * "Created x" once done and "Would create x" on a dry run.
 */
export function tell(past: string, infinitive: string, rest: string): Line {
	return { done: `${PREFIX}${past} ${rest}`, planned: `${PREFIX}Would ${infinitive} ${rest}` };
}

/**
 * A verb in both tenses, for the lines {@link tell} says with it: the pair is
 * spelled once, so every command's dry run says it alike.
 */
function verb(past: string, infinitive: string): (rest: string) => Line {
	return (rest) => tell(past, infinitive, rest);
}

/** The verbs more than one command's plan says a file with. */
export const added = verb("Added", "add");
export const created = verb("Created", "create");
export const replaced = verb("Replaced", "replace");
export const updated = verb("Updated", "update");
export const wrote = verb("Wrote:", "write:");

/** A diagnostic as a plan line: a fact, so the same in both tenses. */
export function reported(diagnostic: Diagnostic): Said {
	return { diagnostic };
}

/**
 * Where a command speaks: its diagnostics ({@link Report}), and every other
 * line it prints. A command never prints for itself, so a test hands its
 * context a report of its own and hears every diagnostic, or a {@link Stdio}
 * of its own and reads every line as the terminal printed it.
 */
export interface Terminal extends Report {
	/** A line as given, to stdout: what a command's output is (`scan`, `preload-fonts`, a plan's lines). */
	line(text: string): void;
	/** A line the CLI says about itself now, outside any plan: prefixed, to stdout. */
	say(text: string): void;
	/** Text to stdout as it is, for a pipe to read: `build`'s CSS without `-o`. */
	write(chunk: string): void;
	/**
	 * A problem that carries no code — a rebuild that failed, a watcher that
	 * threw — prefixed, to stderr, with what was thrown after it.
	 */
	problem(text: string, cause?: unknown): void;
}

/**
 * Say `line` through `out` in the tense the run is in — what was done, or on a
 * dry run what would be — and a diagnostic as a diagnostic, the same in both.
 */
export function speak(out: Terminal, line: Said, dryRun: boolean): void {
	if ("diagnostic" in line) out.report(line.diagnostic);
	else out.line(dryRun ? line.planned : line.done);
}

/**
 * Where a {@link Terminal}'s text ends up, once it is said: the process's stdout
 * and stderr, or, for a test, lines it reads back (the context's `stdio` part,
 * cli/context.ts). What a line says, and how a diagnostic is printed, is the
 * terminal's; this only carries it out.
 */
export interface Stdio {
	/** A line to stdout. */
	log(line: string): void;
	/** Text to stdout as it is. */
	write(chunk: string): void;
	/** A line to stderr, with what was thrown after it when there is something. */
	error(line: string, cause?: unknown): void;
}

/**
 * The process's stdout and stderr. A line goes through the console, which
 * prints what was thrown with its stack.
 */
const PROCESS_STDIO: Stdio = {
	log: (line) => console.log(line),
	write: (chunk) => {
		process.stdout.write(chunk);
	},
	error: (line, cause) => {
		if (cause === undefined) console.error(line);
		else console.error(line, cause);
	},
};

/** The lines of a {@link Terminal}, to `stdio`, with `report` saying its diagnostics. */
export function speakingTo(report: Report, stdio: Stdio = PROCESS_STDIO): Terminal {
	return {
		report: (diagnostic) => report.report(diagnostic),
		line: (text) => stdio.log(text),
		say: (text) => stdio.log(`${PREFIX}${text}`),
		write: (chunk) => stdio.write(chunk),
		problem: (text, cause) => stdio.error(`${PREFIX}${text}`, cause),
	};
}

/**
 * The process's terminal: each diagnostic printed to stderr once, however many
 * times it is reported, and the page that explains its code printed under the
 * first message that carries the code. A build with forty instances of one
 * code should say where to read about it once; forty copies of the same link
 * is noise that teaches people to skim past the warnings entirely.
 *
 * One per run of a command, so a rebuild says its warnings again. `indent`
 * sets every diagnostic in, for a command that prints them under what they are
 * about. Everything it prints goes to `stdio`: the process's own, unless a
 * test's context hands in another.
 */
export function terminal(indent = "", stdio: Stdio = PROCESS_STDIO): Terminal {
	const printed = new Set<string>();
	const linked = new Set<string>();
	return speakingTo(
		{
			report(diagnostic) {
				if (printed.has(diagnostic.message)) return;
				printed.add(diagnostic.message);
				stdio.error(`${indent}${diagnostic.message}`);
				const { code, url } = diagnostic;
				if (linked.has(code)) return;
				linked.add(code);
				stdio.error(`${indent}  ${url}`);
			},
		},
		stdio,
	);
}

/** The exit code of a run that stopped on purpose, with a diagnostic that says why (docs/cli.md#exit-codes). */
const EXIT_STOPPED = 1;

/**
 * The exit code of a run that failed on a bug: `EX_SOFTWARE`, from BSD's
 * sysexits.h, so a script can tell a crash from a refusal without reading the
 * text.
 */
const EXIT_INTERNAL_ERROR = 70;

/** Where a crash is to be reported: the package's `bugs` page. */
const ISSUES = "https://github.com/rainbowindex/rainbowindex/issues";

/** What a crash is said with, after the prefix and ahead of what was thrown: a bug, and where to report it. */
const INTERNAL_ERROR = `Internal error: this is a bug in rainbowindex. Report it at ${ISSUES}:`;

/**
 * Whether `err` is a system call's answer (`EACCES`, `EISDIR`, `ENOTDIR`, …). A
 * Node error that carries a `code` and no `syscall` (`ERR_INVALID_ARG_TYPE`) is
 * no refusal: it is code that called Node wrongly.
 */
function isSystemError(err: unknown): boolean {
	return err instanceof Error && "syscall" in err && typeof err.syscall === "string";
}

/**
 * Say why a run failed, and answer whether it stopped on purpose. A
 * {@link DiagnosticError} is a stop — whatever threw it, a command, the parser
 * or the engine — and is reported through `out`, with its page. What the
 * system refused is the project's to fix, so it is a stop too, with RI-1627 and
 * what the system said. Anything else is a bug, said as one, with what was thrown
 * and where (its stack). A run that ends says it once ({@link printFailure}); a
 * watch rebuild says it for each build that fails, and goes on.
 */
export function sayFailure(err: unknown, out: Terminal): boolean {
	if (err instanceof DiagnosticError) {
		out.report(err.diagnostic);
		return true;
	}
	if (isSystemError(err)) {
		out.report(diagnostic("RI-1627", errorMessage(err)));
		return true;
	}
	out.problem(INTERNAL_ERROR, err);
	return false;
}

/**
 * Print why a run failed ({@link sayFailure}), through a {@link terminal}, and
 * answer the code it exits with: {@link EXIT_STOPPED} for a stop,
 * {@link EXIT_INTERNAL_ERROR} for a bug.
 */
export function printFailure(err: unknown): number {
	return sayFailure(err, terminal()) ? EXIT_STOPPED : EXIT_INTERNAL_ERROR;
}
