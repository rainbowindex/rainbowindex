/**
 * The promises every command that writes makes, held over the command table
 * (src/cli/commands.ts) rather than over the commands someone remembered:
 *
 * - a path a flag names for a command to write to, or beside, is held to the
 *   project by one rule before anything is planned (`Invocation.run`,
 *   cli/args.ts);
 * - a file a command generates whole never replaces a person's file without a
 *   copy: it is kept as `.bak` with RI-1604, a `.bak` already there — or
 *   anything else in its place — stops the run, and a dry run says the copy it
 *   would make (`generatedFile`, cli/generated.ts);
 * - a command that writes takes `--dry-run`, and then says what it would do and
 *   does none of it: no file written, nothing installed (`applyPlan`,
 *   cli/plan.ts).
 *
 * Each list was a handful of hand-picked rows in the suite of one command, and
 * every path that escaped was a row nobody wrote. Here a command with no row in
 * {@link SAMPLES} or {@link DRY_RUNS} does not compile, and a flag or a
 * generated file it gains is covered the moment the table says so. What each
 * command writes, and how it says it, is its own suite's.
 */

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { COMMANDS, type Subcommand } from "../../src/cli/commands.js";
import {
	CSS_INPUT,
	CSS_INPUT_FONTS,
	CSS_INPUT_TYPES,
	DRY_RUN,
	type FlagSpec,
} from "../../src/cli/flags.js";
import { captureCommands, recordingRunner, SUBCOMMANDS } from "../helpers/engine/cli.js";
import { throwsDiagnostic, withCode } from "../helpers/kit/diagnostics.js";
import { BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { files, type ProjectFiles, read, testProject, write } from "../helpers/fs/test-project.js";
import { APPS } from "./cli-kit.js";

const cli = captureCommands();

const THEME = `${BRAND_THEME}@text { lg: 1.125rem, 1.5; }\n`;

/** One command, run the way a person runs it, on a project it can finish in. */
interface Sample {
	/** The command line, with what the command needs to run and nothing it may install. */
	readonly argv: readonly string[];
	readonly project: ProjectFiles;
	/**
	 * Every file the run generates whole, from the project root. `build` writes
	 * where `-o` says as a build writes its output, and the commands that write
	 * a person's files into the app — a config, a stylesheet — each keep them by
	 * a rule of their own, which their suites hold.
	 */
	readonly generates: readonly string[];
}

const SAMPLES: Record<Subcommand, Sample> = {
	build: { argv: ["build", "--css", "app.css"], project: { "app.css": THEME }, generates: [] },
	init: { argv: ["init"], project: {}, generates: [] },
	create: { argv: ["create", "app"], project: {}, generates: [] },
	migrate: {
		argv: ["migrate", "tailwind", "--css", "src/index.css"],
		project: APPS.tailwind,
		generates: ["src/index.rainbowindex.css", "migration-report.md"],
	},
	"generate-types": {
		argv: ["generate-types", "--css", "app.css"],
		project: { "app.css": THEME },
		generates: ["rainbowindex-env.d.ts"],
	},
	"generate-snapshot": {
		argv: ["generate-snapshot", "--css", "app.css"],
		project: { "app.css": THEME },
		generates: ["rainbowindex-snapshot.ts"],
	},
	"generate-tokens": {
		argv: ["generate-tokens", "--css", "app.css"],
		project: { "app.css": THEME },
		generates: ["rainbowindex-tokens.ts", "tokens.json"],
	},
	"preload-fonts": {
		argv: ["preload-fonts", "--css", "app.css"],
		project: { "app.css": THEME },
		generates: [],
	},
	scan: { argv: ["scan", "app.css"], project: { "app.css": THEME }, generates: [] },
};

/** The flags `command` takes, read alike whatever options they land on. */
function flagsOf(command: Subcommand): readonly FlagSpec<unknown>[] {
	return COMMANDS[command].flags;
}

/** Whether `command` takes `--dry-run`: the flag itself, by reference, as the table hands it out. */
const takesDryRun = (command: Subcommand): boolean =>
	flagsOf(command).some((flag) => flag === DRY_RUN);

/** `command`'s sample, as a dry run where the command has one: a case that regresses then writes nothing. */
function dryArgv(command: Subcommand): string[] {
	const { argv } = SAMPLES[command];
	return takesDryRun(command) ? [...argv, "--dry-run"] : [...argv];
}

/** Every flag a command takes that names a path it writes to, or beside, and how a refusal names it. */
const WRITING_PATH_FLAGS = SUBCOMMANDS.flatMap((command) =>
	flagsOf(command).flatMap((flag) =>
		flag.projectPath === undefined ? [] : [[command, flag.names[0], flag.projectPath] as const],
	),
);

describe("a path a flag names for a command to write to", () => {
	it.each(WRITING_PATH_FLAGS)(
		"%s %s, out of the project, is refused before anything is planned",
		async (command, flag, what) => {
			// The project sits in a folder of the test's own, so a path that
			// escapes it lands where the test can look, and nowhere else.
			const sandbox = testProject({ "app/package.json": "{}" });
			for (const outside of ["../escape/file.css", join(sandbox, "escape/file.css")]) {
				await expect(
					cli.run(join(sandbox, "app"), [...dryArgv(command), flag, outside]),
				).rejects.toThrow(
					throwsDiagnostic(
						"RI-1622",
						`The ${what} "${outside}" resolves outside the project. Use a path inside it.`,
					),
				);
			}
			expect(existsSync(join(sandbox, "escape"))).toBe(false);
		},
	);

	it("is read inside the app create makes, not the folder it runs in", async () => {
		// `--css` goes to the `init` that runs in the new app, so a stylesheet
		// beside the app is outside the project it writes to.
		const root = testProject();
		const beside = join(root, "shared.css");
		await expect(cli.run(root, ["create", "app", "--dry-run", "--css", beside])).rejects.toThrow(
			throwsDiagnostic("RI-1622", `The stylesheet path "${beside}" resolves outside the project.`),
		);
		const inside = join(root, "app/src/index.css");
		await expect(
			cli.run(root, ["create", "app", "--dry-run", "--css", inside]),
		).resolves.toBeUndefined();
	});

	it("is every flag that names a file or a folder, but the stylesheets a command only reads", () => {
		const readOnly = new Set<FlagSpec<unknown>>([CSS_INPUT, CSS_INPUT_TYPES, CSS_INPUT_FONTS]);
		const unheld = SUBCOMMANDS.flatMap((command) =>
			flagsOf(command)
				.filter((flag) => flag.valueName === "<file>" || flag.valueName === "<dir>")
				.filter((flag) => flag.projectPath === undefined && !readOnly.has(flag))
				.map((flag) => `${command} ${flag.names[0]}`),
		);
		expect(unheld).toEqual([]);
	});
});

/** Every file a command generates, by the command that does. */
const GENERATED = SUBCOMMANDS.flatMap((command) =>
	SAMPLES[command].generates.map((output) => [command, output] as const),
);

/** A file of a person's, where a command generates one. */
const THEIRS = "A file of mine, which no command wrote.\n";

/**
 * What can stand where a backup goes: an earlier original, the only copy of
 * it there may be, or a folder. Either stops the run.
 */
const IN_THE_WAY = {
	"an earlier backup": (root: string, path: string) => write(root, path, "An earlier original.\n"),
	"a folder": (root: string, path: string) => mkdirSync(join(root, path), { recursive: true }),
} as const;

const STOPPED = GENERATED.flatMap(([command, output]) =>
	Object.entries(IN_THE_WAY).map(([what, put]) => [command, what, output, put] as const),
);

describe("a file a command generates", () => {
	it.each(GENERATED)(
		"%s keeps a person's %s as .bak before writing over it, and says so",
		async (command, output) => {
			const root = testProject(SAMPLES[command].project);
			write(root, output, THEIRS);

			await cli.run(root, SAMPLES[command].argv);

			expect(read(root, `${output}.bak`)).toBe(THEIRS);
			expect(read(root, output)).not.toBe(THEIRS);
			expect(cli.printedCodes()).toEqual(["RI-1604"]);
			expect(withCode(cli.printed(), "RI-1604")).toEqual([
				expect.stringContaining(
					`"${join(root, output)}" exists and doesn't appear to be auto-generated.`,
				),
			]);
			expect(cli.logs).toContain(
				`[rainbowindex] Saved the original to "${join(root, output)}.bak" before overwriting it.`,
			);
		},
	);

	it.each(STOPPED)(
		"%s stops at %s beside a person's %s, and writes nothing",
		async (command, _what, output, put) => {
			const root = testProject(SAMPLES[command].project);
			write(root, output, THEIRS);
			put(root, `${output}.bak`);
			const before = files(root);

			await expect(cli.run(root, SAMPLES[command].argv)).rejects.toThrow(
				throwsDiagnostic(
					"RI-1604",
					"is already there. It may be the only copy of an earlier original. Nothing was written.",
				),
			);

			expect(files(root)).toEqual(before);
		},
	);

	it.each(GENERATED)(
		"%s, on a dry run, says it would keep a person's %s, and keeps nothing",
		async (command, output) => {
			const root = testProject(SAMPLES[command].project);
			write(root, output, THEIRS);
			const before = files(root);

			await cli.run(root, [...SAMPLES[command].argv, "--dry-run"]);

			expect(files(root)).toEqual(before);
			expect(cli.logs).toContain(
				`[rainbowindex] Would save the original to "${join(root, output)}.bak" before overwriting it.`,
			);
		},
	);

	it.each(GENERATED)(
		"%s replaces an earlier %s of its own without a copy",
		async (command, output) => {
			// An earlier run's file, which this run has to rewrite: what the command
			// wrote, with something after the mark it opens with.
			const root = testProject(SAMPLES[command].project);
			await cli.run(root, SAMPLES[command].argv);
			write(root, output, `${read(root, output)}\nFrom an earlier version.\n`);

			await cli.run(root, SAMPLES[command].argv);

			expect(existsSync(join(root, `${output}.bak`))).toBe(false);
			expect(read(root, output)).not.toContain("From an earlier version.");
		},
	);
});

/** One dry run: a command line and a project it finishes in, and a line its plan says in the future tense. */
interface DrySample extends Pick<Sample, "argv" | "project"> {
	/** How a line the run prints to stdout starts. */
	readonly says: string;
}

/**
 * Every command's dry run — or `null` for a command that takes no
 * `--dry-run`: one that writes nothing (`preload-fonts`, `scan`), and `build`,
 * whose output is what it is run for.
 */
const DRY_RUNS: Record<Subcommand, DrySample | null> = {
	build: null,
	init: {
		argv: ["init"],
		project: APPS.react,
		says: "[rainbowindex] Would create Vite config: vite.config.ts",
	},
	create: {
		argv: ["create", "app"],
		project: {},
		says: "[rainbowindex] Would then wire the new app as `rainbowindex init` does.",
	},
	migrate: { ...SAMPLES.migrate, says: "[rainbowindex] Would write: migration-report.md" },
	"generate-types": {
		...SAMPLES["generate-types"],
		says: "[rainbowindex] Would write: rainbowindex-env.d.ts",
	},
	"generate-snapshot": {
		...SAMPLES["generate-snapshot"],
		says: "[rainbowindex] Would write: rainbowindex-snapshot.ts",
	},
	"generate-tokens": {
		...SAMPLES["generate-tokens"],
		says: "[rainbowindex] Would write: rainbowindex-tokens.ts",
	},
	"preload-fonts": null,
	scan: null,
};

/** A line a plan says once a step is taken, which a dry run never says. */
const DONE =
	/^\[rainbowindex\] (Wrote|Added|Created|Updated|Replaced|Imported|Set|Saved|Installing|Running|Initialized)\b/;

const WITH_DRY_RUNS = SUBCOMMANDS.flatMap((command) => {
	const sample = DRY_RUNS[command];
	return sample === null ? [] : [[command, sample] as const];
});

describe("a dry run", () => {
	it("is in the table for every command that takes one, and for no other", () => {
		const taking = SUBCOMMANDS.filter(takesDryRun);
		expect(taking).toEqual(WITH_DRY_RUNS.map(([command]) => command));
	});

	it.each(WITH_DRY_RUNS)(
		"%s says its plan, and writes and installs nothing",
		async (_command, { argv, project, says }) => {
			// Nothing reaches the network: every fetch answers 404. An install, which
			// a dry run never runs, is recorded rather than run if one ever is.
			vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
			const runner = recordingRunner();
			const root = testProject(project);
			const before = files(root);

			await cli.run(root, [...argv, "--dry-run"], { parts: { runner } });

			expect(files(root)).toEqual(before);
			expect(runner.runs).toEqual([]);
			expect(cli.logs.filter((line) => line.startsWith(says))).toHaveLength(1);
			expect(cli.logs.filter((line) => DONE.test(line))).toEqual([]);
		},
	);
});
