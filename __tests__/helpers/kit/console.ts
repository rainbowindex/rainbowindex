/**
 * What the code under test printed, captured line by line instead of reaching
 * the terminal, and read one way whichever way it went out: what it said, its
 * messages, their codes.
 *
 * A CLI command prints through its context's terminal (cli/say.ts), so a suite
 * that runs one hands the context stdio of its own ({@link captureTerminal})
 * and patches nothing. What prints for itself is read off the console
 * ({@link captureConsole}, {@link consoleFromHere}): the development console's
 * `console.warn` (runtime.ts), and the CLI entry's help, version and the
 * failure it ends a run with, which print before a context exists or after it
 * is gone.
 */

import { beforeEach, vi } from "vitest";
import type { Stdio } from "../../../src/cli/say.js";
import { PREFIX } from "../../../src/runtime.js";
import { diagnosticUrl } from "../../../src/diagnostics.js";
import { warningCode } from "../../../src/editor/compat.js";
import { escapeRegExp } from "../../../src/text.js";
import { codesOf } from "./diagnostics.js";

/** A line that only links a code's page, which the terminal prints under its first message. */
const PAGE_LINE = new RegExp(`^${escapeRegExp(diagnosticUrl("RI-"))}\\d{4}$`);

/**
 * The messages among the lines a command wrote to stderr: each with the
 * indentation it was set in trimmed (`scan` sets them in under a file), and
 * the page lines left out — so `codesOf` and `withCode` read what a command
 * printed as they read what a compile reported.
 */
export function printedMessages(lines: readonly string[]): string[] {
	return lines.map((line) => line.trim()).filter((line) => !PAGE_LINE.test(line));
}

/** Whether a line of stderr starts a message: a diagnostic, or what the CLI says of itself. */
const startsMessage = (line: string): boolean =>
	warningCode(line) !== null || line.startsWith(PREFIX.trimEnd());

/**
 * {@link printedMessages} of a stderr captured whole, as text: what a run of
 * the built CLI printed, read as an in-process command's is. A message of more
 * than one line is one message: a line that starts neither a diagnostic
 * (`[RI-NNNN]`) nor what the CLI says of itself (`[rainbowindex]`) continues
 * the message before it, as RI-1624's second line does. Nothing printed is no
 * message.
 */
export function printedMessagesOf(stderr: string): string[] {
	const messages: string[] = [];
	for (const line of stderr.trimEnd().split("\n")) {
		const text = line.trim();
		if (PAGE_LINE.test(text)) continue;
		const last = messages.length - 1;
		if (last >= 0 && !startsMessage(text)) messages[last] += `\n${line}`;
		else messages.push(line);
	}
	return messages.map((message) => message.trim()).filter((message) => message !== "");
}

/** The reads a suite asks of what was printed to stdout and stderr. */
export interface PrintedReads {
	/** Everything said on stdout, as one text: a line each. */
	said(): string;
	/** The messages printed on stderr, their codes' page lines left out ({@link printedMessages}). */
	printed(): string[];
	/** The code of each message printed on stderr, in order. */
	printedCodes(): string[];
}

/**
 * {@link PrintedReads} over a process's stdout and stderr, each captured whole
 * as text ({@link printedMessagesOf}): what a run of the built CLI printed,
 * read as an in-process command's is.
 */
export function printedReadsOf(stdout: string, stderr: string): PrintedReads {
	return {
		said: () => stdout.replace(/\n$/, ""),
		printed: () => printedMessagesOf(stderr),
		printedCodes: () => codesOf(printedMessagesOf(stderr)),
	};
}

/** Lines printed to stdout and stderr, and the reads a suite asks of them. */
export interface Printed extends PrintedReads {
	/** Each line said on stdout. */
	readonly logs: string[];
	/** Each line printed on stderr. */
	readonly errors: string[];
	/** Forget everything captured so far, for a test that reads one run of several. */
	clear(): void;
}

/** {@link Printed} over empty lines, with `more` forgotten by its `clear` too. */
function printedLines(more: readonly string[][] = []): Printed {
	const logs: string[] = [];
	const errors: string[] = [];
	return {
		logs,
		errors,
		clear() {
			for (const lines of [logs, errors, ...more]) lines.length = 0;
		},
		said: () => logs.join("\n"),
		printed: () => printedMessages(errors),
		printedCodes: () => codesOf(printedMessages(errors)),
	};
}

// --- a CLI command, through its context ---------------------------------------

/**
 * The stdio a CLI context prints to, kept: hand it to the context in place of
 * the process's, `cliContext(root, { stdio: out })`, or to a run,
 * `parsed(argv).run(cliContext(root, { stdio: out }))`. Every terminal of
 * the run prints into it as it prints to the process — the prefix, each
 * diagnostic once with its page, the indent `scan` sets them in — so what is
 * read here is what a person would see.
 */
export interface CapturedTerminal extends Printed, Stdio {
	/** Each line said on stdout: a command's output (`line`) and what it says of itself (`say`). */
	readonly logs: string[];
	/**
	 * Each line printed on stderr, in order: a problem, with what was thrown
	 * after it, and each diagnostic as the terminal printed it, its page under
	 * it the first time its code is said.
	 */
	readonly errors: string[];
	/** Each chunk written to stdout as it is: `build`'s CSS with no `-o`. */
	readonly stdout: string[];
}

/**
 * A {@link CapturedTerminal} for every test of the block it is called in — a
 * file's top level or a `describe` body — starting empty for each test.
 */
export function captureTerminal(): CapturedTerminal {
	const stdout: string[] = [];
	const lines = printedLines([stdout]);
	const captured: CapturedTerminal = {
		...lines,
		stdout,
		log: (line) => {
			lines.logs.push(line);
		},
		write: (chunk) => {
			stdout.push(chunk);
		},
		// Read as the console capture reads `console.error(line, cause)`: what was
		// thrown, after the line, as its text.
		error: (line, cause) => {
			lines.errors.push(cause === undefined ? line : `${line} ${String(cause)}`);
		},
	};
	beforeEach(captured.clear);
	return captured;
}

// --- what prints for itself, through the console -------------------------------

export interface CapturedConsole extends Printed {
	/** Each `console.log` call, its arguments joined by a space. */
	readonly logs: string[];
	/** Each `console.error` call, joined the same way. */
	readonly errors: string[];
	/** Each `console.warn` call, joined the same way. */
	readonly warns: string[];
}

/** An empty capture, and the spies that fill it. */
function capture(): { captured: CapturedConsole; spy: () => void } {
	const warns: string[] = [];
	const captured: CapturedConsole = { ...printedLines([warns]), warns };
	const into =
		(lines: string[]) =>
		(...args: unknown[]): void => {
			lines.push(args.map(String).join(" "));
		};
	const spy = () => {
		captured.clear();
		vi.spyOn(console, "log").mockImplementation(into(captured.logs));
		vi.spyOn(console, "error").mockImplementation(into(captured.errors));
		vi.spyOn(console, "warn").mockImplementation(into(captured.warns));
	};
	return { captured, spy };
}

/**
 * Capture the console for every test of the block it is called in — a file's
 * top level or a `describe` body — starting empty for each test: for code
 * that prints for itself, the development console and the CLI entry. A CLI
 * command prints through its context, into a {@link captureTerminal}. The
 * spies are undone between tests by the suite's `restoreMocks`
 * (vitest.config.ts).
 */
export function captureConsole(): CapturedConsole {
	const { captured, spy } = capture();
	beforeEach(spy);
	return captured;
}

/**
 * Capture the console from now until the running test ends, for the one test
 * of a block that needs it — after a fresh import (modules.ts), say, whose
 * module has to load before the console is taken. Lines read as
 * {@link captureConsole} reads them, every argument joined; the spies are
 * undone with the test's own by `restoreMocks`.
 *
 *     const { ri } = await freshImport(() => import("../../../src/merge/index.js"), { env });
 *     const out = consoleFromHere();
 *     ri("p-4", 5);
 *     expect(out.warns).toHaveLength(1);
 */
export function consoleFromHere(): CapturedConsole {
	const { captured, spy } = capture();
	spy();
	return captured;
}
