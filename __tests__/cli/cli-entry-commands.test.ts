/**
 * The CLI's binary and the run it starts (src/entries/cli.ts, src/cli/main.ts):
 * the binary hands `main` the process's argv and folder and exits with the
 * code it answers; `main` answers the help and the version itself, runs what
 * the command line parses to in the folder it is handed, and stops a watch on
 * the process's signal. What each command does is the command table's
 * (cli-args.test.ts) and the commands' own suites', and how every ending exits
 * — a stop 1, a crash 70 — is cli-exit-codes.test.ts's; here only the one
 * ending no command row can make: a failure that is not an `Error`.
 *
 * Each case runs `main` in process as the binary does (src/cli/main.ts),
 * printing to the console.
 */

import { describe, expect, it, vi } from "vitest";
import { entryExports } from "../../scripts/lib/exports.mjs";
import { main } from "../../src/cli/main.js";
import { expectRules } from "../helpers/engine/compiled-css.js";
import { captureConsole } from "../helpers/kit/console.js";
import { eventually } from "../helpers/kit/eventually.js";
import { repoPath } from "../helpers/checkout/repo.js";
import { entry, files, read, testProject } from "../helpers/fs/test-project.js";
import { CRASH_BANNER, crashingContext } from "./cli-kit.js";

const out = captureConsole();

/** A project `build` compiles one class out of. */
const PROJECT = {
	"src/App.tsx": '<div className="flex" />',
	"src/index.css": entry('@source "./src/**/*.tsx";\n'),
};

/** The listeners on each signal a watch stops on. */
const signalListeners = () => ({
	SIGINT: process.listeners("SIGINT"),
	SIGTERM: process.listeners("SIGTERM"),
});

describe("the binary", () => {
	it("exports nothing: a module that imports it gets nothing to call", () => {
		expect(entryExports(repoPath("src/entries/cli.ts"))).toEqual({ values: [], types: [] });
	});
});

describe("early exits", () => {
	it("prints the help when called with no arguments, and runs nothing", async () => {
		const root = testProject();
		expect(await main([], root)).toBe(0);
		expect(out.said()).toContain("Usage");
		expect(out.errors).toEqual([]);
		expect(files(root)).toEqual({});
	});

	it("prints a command's help on --help, and does not run the command", async () => {
		const root = testProject(PROJECT);
		expect(await main(["build", "-o", "out.css", "--help"], root)).toBe(0);
		expect(out.said()).toContain("rainbowindex build: ");
		expect(Object.keys(files(root))).toEqual(Object.keys(PROJECT).sort());
	});

	it("--version prints the build-injected version placeholder", async () => {
		// __RI_VERSION__ is injected by tsup; running from source it is undefined,
		// and the version is runtime.ts's placeholder, as the editor entry's is.
		expect(await main(["--version"], testProject())).toBe(0);
		expect(out.logs).toEqual(["0.0.0-dev"]);
	});
});

describe("running the command", () => {
	it("runs what the command line parses to, in the folder it is handed", async () => {
		const root = testProject(PROJECT);
		expect(await main(["build", "-o", "out.css"], root)).toBe(0);
		expectRules(read(root, "out.css"), ["flex"]);
		expect(out.logs).toEqual(["[rainbowindex] Built: out.css"]);
	});

	it("ends the process on a signal, once a command that asked for one has stopped", async () => {
		// The run knows nothing of the process; `main` is what ends it.
		const root = testProject(PROJECT);
		const before = signalListeners();
		const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
		const running = main(["build", "--watch", "-o", "out.css"], root);
		await eventually(
			"the watch to listen for a signal",
			() => process.listenerCount("SIGTERM") > before.SIGTERM.length,
		);
		expect(process.listeners("SIGINT")).toHaveLength(before.SIGINT.length + 1);
		expect(process.listeners("SIGTERM")).toHaveLength(before.SIGTERM.length + 1);
		expect(exit).not.toHaveBeenCalled();

		process.emit("SIGTERM");

		expect(await running).toBe(0);
		expect(exit).toHaveBeenCalledWith(0);
		expect(signalListeners()).toEqual(before);
	});

	it("listens for no signal when the command runs to its end", async () => {
		const before = signalListeners();
		expect(await main(["build", "-o", "out.css"], testProject(PROJECT))).toBe(0);
		expect(signalListeners()).toEqual(before);
	});
});

describe("failure handling", () => {
	it("says a failure that is not an Error as a bug, and exits 70", async () => {
		const crash = crashingContext("plain string failure");
		expect(await main(["scan", "src/**/*.tsx"], testProject(), undefined, crash)).toBe(70);
		expect(out.errors).toEqual([`${CRASH_BANNER} plain string failure`]);
	});
});
