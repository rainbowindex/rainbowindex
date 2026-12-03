/**
 * The CLI's entry (src/entries/cli.ts): it hands its argv to the command table
 * and runs what that parses to in the folder the process runs in, and stops a
 * watch on a signal. What each command does is the command table's
 * (cli-args.test.ts) and the commands' own suites', and how every ending exits
 * — a stop 1, a crash 70 — is cli-exit-codes.test.ts's; here only the one
 * ending no command row can make: a rejection that is not an `Error`.
 *
 * Each case runs the entry in process (`runEntry`, cli-kit.ts). The table parses
 * for real — `--help` and `--version` answer as they do in a shell — and the
 * invocation it hands back is the one fake: its `run` records the folder it was
 * asked to run in.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StopRequested } from "../../src/cli/build-command.js";
import { captureConsole } from "../helpers/console.js";
import { CRASH_BANNER, runEntry, settle } from "./cli-kit.js";

const run = vi.fn(async (_cwd: string, _stopRequested?: StopRequested): Promise<void> => {});

const out = captureConsole();

/** Run the entry on `args`, with the recording `run` in place of the command's. */
const runCLI = (args: string[], { started = false } = {}) => runEntry(args, { run, started });

beforeEach(() => {
	run.mockReset();
	run.mockResolvedValue(undefined);
});

describe("CLI entry", () => {
	it("exports nothing: a module that imports it gets nothing to call", async () => {
		await runCLI(["--version"]);
		expect(Object.keys(await import("../../src/entries/cli.js"))).toEqual([]);
	});
});

describe("CLI entry — early exits", () => {
	it("prints help when called with no arguments", async () => {
		await runCLI([]);
		expect(out.said()).toContain("rainbowindex");
		expect(run).not.toHaveBeenCalled();
	});

	it("--help exits before running a command", async () => {
		await runCLI(["--help"]);
		expect(out.said()).toContain("Usage");
		expect(run).not.toHaveBeenCalled();
	});

	it("--version prints the build-injected version placeholder", async () => {
		await runCLI(["--version"]);
		// __RI_VERSION__ is injected by tsup; running from source it is undefined,
		// and the version is runtime.ts's placeholder, as the editor entry's is.
		expect(out.logs).toContain("0.0.0-dev");
		expect(run).not.toHaveBeenCalled();
	});
});

describe("CLI entry — running the command", () => {
	it("runs what the command line parses to, once, in the folder the process runs in", async () => {
		await runCLI(["scan", "src/**/*.tsx"]);
		expect(run).toHaveBeenCalledTimes(1);
		expect(run).toHaveBeenCalledWith(process.cwd(), expect.any(Function));
	});

	it("ends the process on a signal, once a command that asked for one has stopped", async () => {
		// The run knows nothing of the process; the entry is what ends it.
		const before = { SIGINT: process.listeners("SIGINT"), SIGTERM: process.listeners("SIGTERM") };
		const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
		run.mockImplementationOnce(async (_cwd, stopRequested) => {
			await stopRequested?.();
		});
		// The run waits for the signal, so the entry is read once it has started it.
		await runCLI(["build", "--watch", "-o", "out.css"], { started: true });
		expect(process.listeners("SIGINT")).toHaveLength(before.SIGINT.length + 1);
		expect(process.listeners("SIGTERM")).toHaveLength(before.SIGTERM.length + 1);
		expect(exit).not.toHaveBeenCalled();

		process.emit("SIGTERM");
		await settle();

		expect(exit).toHaveBeenCalledWith(0);
		expect(process.listeners("SIGINT")).toEqual(before.SIGINT);
		expect(process.listeners("SIGTERM")).toEqual(before.SIGTERM);
	});

	it("listens for no signal when the command runs to its end", async () => {
		const before = [process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")];
		await runCLI(["build", "-o", "out.css"]);
		expect([process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")]).toEqual(before);
	});
});

describe("CLI entry — failure handling", () => {
	it("says a rejection that is not an Error as a bug, and exits 70", async () => {
		run.mockRejectedValueOnce("plain string failure");
		const { exit } = await runCLI(["scan", "src/**/*.tsx"]);
		expect(out.errors).toEqual([`${CRASH_BANNER} plain string failure`]);
		expect(exit).toBe(70);
	});
});
