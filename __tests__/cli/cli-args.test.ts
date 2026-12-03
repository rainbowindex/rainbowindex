/**
 * The command line (src/cli/args.ts): what it parses to, the help screens
 * (cli/help.ts) that read the same table, and how an invocation runs `build` —
 * to stdout, to a file, or watching. What every other command does once it
 * runs is its own suite's (cli-build, cli-generate-types, …); that the entry
 * hands the parse its argv and stops a watch on a signal is
 * cli-entry-commands.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { parseArgs } from "../../src/cli/args.js";
import type { StopRequested } from "../../src/cli/build-command.js";
import { COMMANDS } from "../../src/cli/commands.js";
import { cliContext } from "../../src/cli/context.js";
import { printHelp } from "../../src/cli/help.js";
import { escapeRegExp } from "../../src/text.js";
import { parsed, SUBCOMMANDS } from "../helpers/cli.js";
import { captureConsole, captureTerminal, consoleFromHere } from "../helpers/console.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";
import { eventually } from "../helpers/eventually.js";
import { readRepoFile } from "../helpers/repo.js";
import { ACTIVATE, read, testProject } from "../helpers/test-project.js";

/** A project `build` compiles one class out of. */
const PROJECT = {
	"src/App.tsx": '<div className="flex" />',
	"src/index.css": `${ACTIVATE}@source "./src/**/*.tsx";\n`,
};

describe("printHelp", () => {
	// Help prints before there is a context to print through: to the console.
	const out = captureConsole();

	/**
	 * The global help lists the subcommands as hand-written prose, so it is the
	 * one place a new command can be added and never surface: `migrate` shipped,
	 * was announced in the changelog and documented as one of the commands, and
	 * was missing from this screen the whole time. Every declared subcommand has
	 * to appear here, and has to be runnable from what the screen shows.
	 */
	it("lists every subcommand, and each one is reachable", () => {
		printHelp();
		const help = out.said();
		for (const command of SUBCOMMANDS) {
			// `build` is the default and is shown by its glob form, not its name.
			if (command !== "build") {
				expect(help, `\`${command}\` missing from the global help`).toContain(
					`rainbowindex ${command}`,
				);
			}
			expect(parseArgs([command, "--help"])).toEqual({ kind: "help", subcommand: command });
		}
	});

	it("prints the global screen", () => {
		printHelp();
		const screen = out.said();
		expect(screen).toContain("Rainbow Index CLI");
		expect(screen).toContain("-v, --version");
		expect(screen).toContain("Environment variables");
	});

	it.each(SUBCOMMANDS)(
		"gives %s a screen of its own, with its usage and its help flag",
		(command) => {
			printHelp(command);
			const screen = out.said();
			expect(screen).toContain(`rainbowindex ${command}: `);
			expect(screen).toContain("Usage:");
			expect(screen).toContain("-h, --help");
		},
	);

	it("offers as the default command's only what the default command takes", () => {
		printHelp();
		const screen = out.said();
		const options = screen.slice(screen.indexOf("Options ("), screen.indexOf("What each other"));
		for (const flag of COMMANDS.build.flags) expect(options).toContain(flag.names[0]);
		expect(options).not.toContain("--template");
		expect(() => parseArgs(["--template", "x"])).toThrow(
			throwsDiagnostic("RI-1621", "isn't supported by build"),
		);
	});

	it("lists what each other command takes, a line each, from the table", () => {
		printHelp();
		const screen = out.said();
		const lines = screen.slice(screen.indexOf("What each other"), screen.indexOf("Environment"));
		for (const command of SUBCOMMANDS.filter((name) => name !== "build")) {
			for (const flag of COMMANDS[command].flags) {
				expect(lines, `${command} ${flag.names[0]}`).toMatch(
					new RegExp(`\\n  ${command} [^\\n]*${escapeRegExp(flag.names[0])}`),
				);
			}
		}
	});

	it("lists the environment variables the docs do, and no other", () => {
		printHelp();
		const screen = out.said();
		const listed = (text: string) => [...new Set(text.match(/\bRI_[A-Z_]+/g))].sort();
		const table = readRepoFile("docs/environment-variables.md")
			.split("\n")
			.filter((line) => line.startsWith("| `RI_"))
			.join("\n");
		expect(listed(screen.slice(screen.indexOf("Environment variables")))).toEqual(listed(table));
	});
});

describe("parseArgs", () => {
	it("defaults to build and collects globs", () => {
		const opts = parsed(["src/**/*.tsx", "app/**/*.tsx", "-o", "out.css"]);
		expect(opts.command).toBe("build");
		expect(opts.options).toEqual({
			globs: ["src/**/*.tsx", "app/**/*.tsx"],
			output: "out.css",
			watch: false,
			minify: false,
		});
	});

	it("accepts flags before the subcommand keyword", () => {
		const opts = parsed(["--strict", "generate-types"]);
		expect(opts.command).toBe("generate-types");
		expect(opts.options).toMatchObject({ strict: true });
	});

	it("accepts a value flag before the keyword without eating it", () => {
		const opts = parsed(["--css", "src/app.css", "preload-fonts"]);
		expect(opts.command).toBe("preload-fonts");
		expect(opts.options).toEqual({ cssFile: "src/app.css" });
	});

	it("reads --init and --create as flags no command takes, not as commands", () => {
		expect(() => parseArgs(["--init"])).toThrow(
			throwsDiagnostic("RI-1621", /Unknown option "--init"/),
		);
		expect(() => parseArgs(["--create", "my-app"])).toThrow(
			throwsDiagnostic("RI-1621", /Unknown option "--create"/),
		);
	});

	// Which commands take `--dry-run`, and that it reaches the run, is
	// cli-contracts.test.ts's, over the command table.

	it("treats --optimize as --minify", () => {
		expect(parsed(["src/**", "--optimize"]).options).toMatchObject({ minify: true });
	});

	it("answers --version, printing nothing itself", () => {
		// The parse runs before there is a context: what it printed would go to the console.
		const out = consoleFromHere();
		expect(parseArgs(["--version"])).toEqual({ kind: "version" });
		expect(out.logs).toEqual([]);
	});

	it("asks for global help when given no arguments at all", () => {
		expect(parseArgs([])).toEqual({ kind: "help" });
	});

	it("asks for subcommand help on `build --help` and global help on `--help build`", () => {
		expect(parseArgs(["build", "--help"])).toEqual({ kind: "help", subcommand: "build" });
		expect(parseArgs(["-h", "build"])).toEqual({ kind: "help", subcommand: undefined });
	});

	it("rejects an unknown option", () => {
		expect(() => parseArgs(["--nope"])).toThrow(
			throwsDiagnostic("RI-1621", /Unknown option "--nope"/),
		);
	});

	it("rejects a positional the command does not take", () => {
		expect(() => parseArgs(["init", "extra"])).toThrow(
			throwsDiagnostic("RI-1621", /Unexpected extra argument/),
		);
	});

	it("requires a directory for create and a glob for scan", () => {
		expect(() => parseArgs(["create"])).toThrow(
			throwsDiagnostic("RI-1621", /create requires a project directory/),
		);
		expect(() => parseArgs(["scan"])).toThrow(
			throwsDiagnostic("RI-1621", /scan requires at least one file or glob/),
		);
	});

	it("requires --output with --watch", () => {
		expect(() => parseArgs(["src/**", "--watch"])).toThrow(
			throwsDiagnostic("RI-1621", /--output is required/),
		);
	});

	it.each([
		[["--css"], "Missing value for --css"],
		[["create", "my-app", "--template"], "Missing value for --template"],
	])("rejects a value flag at the end of argv: %j", (argv, message) => {
		expect(() => parseArgs(argv)).toThrow(throwsDiagnostic("RI-1621", message));
	});

	it("rejects a flag that belongs to another command", () => {
		expect(() => parseArgs(["preload-fonts", "--watch"])).toThrow(
			throwsDiagnostic("RI-1621", "isn't supported by preload-fonts"),
		);
	});

	it("reads a subcommand keyword after a positional as a positional", () => {
		const opts = parsed(["src/**", "generate-types"]);
		expect(opts.command).toBe("build");
		expect(opts.options).toMatchObject({ globs: ["src/**", "generate-types"] });
	});
});

describe("running an invocation", () => {
	// That every path a flag names for a command to write to is held to the
	// project the run is in is cli-contracts.test.ts's, for every such flag.

	const out = captureTerminal();

	/** Run what `argv` parses to in `root`, printing into `out`. */
	const run = (argv: string[], root: string, stopRequested?: StopRequested) =>
		parsed(argv).runWith(cliContext(root, { stdio: out }), stopRequested);

	it("writes the CSS to stdout when no -o names a file", async () => {
		const root = testProject(PROJECT);
		await run(["--css", "src/index.css"], root);
		expect(out.stdout.join("")).toContain(".flex");
		expect(out.logs).toEqual([]);
	});

	it("writes the CSS to the -o inside the project, and says where", async () => {
		const root = testProject(PROJECT);
		await run(["--css", "src/index.css", "-o", "dist/out.css"], root);
		expect(read(root, "dist/out.css")).toContain(".flex");
		expect(out.logs).toEqual(["[rainbowindex] Built: dist/out.css"]);
		expect(out.stdout).toEqual([]);
	});

	it("keeps a --watch running until a stop is requested, and says it stopped", async () => {
		const root = testProject(PROJECT);
		let stop = (): void => {};
		const stopRequested = new Promise<void>((resolve) => {
			stop = resolve;
		});
		const running = run(
			["--css", "src/index.css", "--watch", "-o", "dist/out.css"],
			root,
			() => stopRequested,
		);
		await eventually("the first build", () =>
			out.logs.includes("[rainbowindex] Built: dist/out.css"),
		);
		expect(read(root, "dist/out.css")).toContain(".flex");
		expect(out.logs).not.toContain("\n[rainbowindex] Watcher stopped.");

		stop();
		await running;
		expect(out.logs.at(-1)).toBe("\n[rainbowindex] Watcher stopped.");
	});
});
