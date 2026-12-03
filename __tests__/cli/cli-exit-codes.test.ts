/**
 * How every command ends, as the shell sees it: the exit code, and what goes
 * to stderr — for each kind of ending a command has. A run succeeds; says a
 * diagnostic and goes on; stops on purpose, because what it was asked cannot
 * be done; is refused before it runs, because the command line cannot be read;
 * or crashes, on a bug. Every stop — the parser's, a command's, the engine's —
 * exits 1 with its diagnostic, and only a crash exits 70, said as a bug
 * (cli/say.ts, docs/cli.md#exit-codes); a diagnostic said on the way fails
 * nothing. This is the one suite that says which ending exits how.
 *
 * Each row runs the real entry (src/entries/cli.ts) on a real command line in
 * a project of its own (`runEntry`, cli-kit.ts), with the context's ways out of
 * the process faked: installs and scaffolds are recorded, and what the command
 * prints goes to stdio the test reads. A crash is a context that throws a
 * `TypeError` on first use, so it is raised inside the command itself, as a bug
 * in a planner would be.
 *
 * What a row pins of stderr is each printed line by its code, or by its text
 * when it has none; a code's page, printed under its first message, is left
 * out (`printed`). The command's lines come first, then the entry's: the stop
 * or the bug it ends the run with, which it prints to the console once the
 * command and its context are done, as it prints a command line it cannot read.
 *
 * The rows are keyed by command, and each command by its endings, so a command
 * the table gains, or an ending one of them lacks, does not compile.
 */

import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Subcommand } from "../../src/cli/commands.js";
import { warningCode } from "../../src/diagnostics.js";
import { captureConsole, captureTerminal } from "../helpers/console.js";
import { ACTIVATE, type ProjectFiles, testProject } from "../helpers/test-project.js";
import { CRASH_BANNER, recordingRunner, runEntry, tailwindApp, WIRED_VITE_APP } from "./cli-kit.js";

/** What the command printed, through its context. */
const out = captureTerminal();

/** What the entry printed for itself: how the run ended, when it was not a success. */
const ending = captureConsole();

/** What one run left the shell: its exit code, and each line of stderr by its code or its text. */
interface Ending {
	readonly exit: number;
	readonly stderr: readonly string[];
}

/** Run the entry on `args` in the project at `root`, as `rainbowindex …` there would. */
async function runCLI(root: string, args: readonly string[], crash = false): Promise<Ending> {
	const { exit } = await runEntry(args, {
		cwd: root,
		crash,
		parts: { env: {}, packageManager: "pnpm", runner: recordingRunner(), stdio: out },
	});
	const printed = [...out.printed(), ...ending.printed()];
	return { exit, stderr: printed.map((line) => warningCode(line) ?? line) };
}

/** A Vite app with Rainbow Index already declared, so `init` installs nothing. */
const VITE_APP: ProjectFiles = WIRED_VITE_APP;

/** An entry with a colour no reader can use: RI-1105, said and gone on from. */
const ADVISED: ProjectFiles = {
	...VITE_APP,
	"src/index.css": `${ACTIVATE}@color {\n\tstray: zebra-crossing;\n}\n`,
};

/** A Tailwind v4 entry, for `migrate`. */
const TAILWIND: ProjectFiles = tailwindApp();

/** One command line, the project it runs in, and how it ends. */
interface Row {
	readonly args: readonly string[];
	readonly files?: ProjectFiles;
	/** Run after the files are written, for what files cannot say: a folder. */
	readonly setup?: (root: string) => void;
	readonly expected: Ending;
}

/**
 * How one command ends, each way: every command succeeds, stops, is refused and
 * crashes; saying a diagnostic and going on is for a command that has one.
 */
interface Endings {
	readonly success: readonly Row[];
	readonly reported?: readonly Row[];
	readonly stop: readonly Row[];
	readonly usage: readonly Row[];
	readonly crash: readonly Row[];
}

/**
 * A crash's ending: said as a bug, with what was thrown — the console prints
 * its stack (cli-say.test.ts) — and exit 70, which no stop exits with.
 */
const CRASHED: Ending = {
	exit: 70,
	stderr: [`${CRASH_BANNER} TypeError: The context has no part this run read`],
};

/**
 * `generate-types`, `generate-snapshot`, `generate-tokens` and `preload-fonts`
 * share their front half: each reads the theme and writes from it.
 */
function themeCommand(
	command: "generate-types" | "generate-snapshot" | "generate-tokens" | "preload-fonts",
): Endings {
	// Stdout is what `preload-fonts > preload.html` redirects, so that a theme
	// with no links has none is said here.
	const none =
		command === "preload-fonts" ? ["[rainbowindex] No font preload links to generate."] : [];
	return {
		success: [{ args: [command], files: VITE_APP, expected: { exit: 0, stderr: none } }],
		reported: [
			{ args: [command], files: ADVISED, expected: { exit: 0, stderr: ["RI-1105", ...none] } },
		],
		stop: [{ args: [command, "--css", "missing.css"], expected: { exit: 1, stderr: ["RI-1605"] } }],
		usage: [{ args: [command, "--watch"], expected: { exit: 1, stderr: ["RI-1621"] } }],
		crash: [{ args: [command], files: VITE_APP, expected: CRASHED }],
	};
}

const generateTypes = themeCommand("generate-types");

const ROWS: Readonly<Record<Subcommand, Endings>> = {
	build: {
		success: [
			{
				args: ["src/**/*.tsx", "-o", "out.css"],
				files: VITE_APP,
				expected: { exit: 0, stderr: [] },
			},
		],
		reported: [
			{
				args: ["-o", "out.css"],
				files: { "src/index.css": ACTIVATE },
				expected: { exit: 0, stderr: ["RI-1401", "RI-1603"] },
			},
		],
		stop: [
			{
				args: ["--css", "missing.css", "-o", "out.css"],
				expected: { exit: 1, stderr: ["RI-1605"] },
			},
			{
				args: ["src/**", "-o", "../out.css"],
				files: VITE_APP,
				expected: { exit: 1, stderr: ["RI-1622"] },
			},
		],
		usage: [
			{ args: ["--nope"], expected: { exit: 1, stderr: ["RI-1621"] } },
			{ args: ["src/**", "--watch"], expected: { exit: 1, stderr: ["RI-1621"] } },
		],
		crash: [{ args: ["src/**", "-o", "out.css"], expected: CRASHED }],
	},

	init: {
		success: [{ args: ["init"], files: VITE_APP, expected: { exit: 0, stderr: [] } }],
		reported: [
			{
				args: ["init"],
				files: { ...VITE_APP, "src/main.tsx": "export {};\n", "src/index.css": "" },
				setup: (root) => mkdirSync(join(root, "src/style.css")),
				expected: { exit: 0, stderr: ["RI-1404"] },
			},
		],
		stop: [
			{
				args: ["init"],
				files: { "package.json": JSON.stringify({ name: "app" }) },
				expected: { exit: 1, stderr: ["RI-1623"] },
			},
			{
				args: ["init"],
				files: { ...VITE_APP, "vite.config.ts": "export default {\n\tplugins: someList,\n};\n" },
				expected: { exit: 1, stderr: ["RI-1623"] },
			},
		],
		usage: [{ args: ["init", "extra"], expected: { exit: 1, stderr: ["RI-1621"] } }],
		crash: [{ args: ["init"], files: VITE_APP, expected: CRASHED }],
	},

	create: {
		success: [{ args: ["create", "my-app", "--dry-run"], expected: { exit: 0, stderr: [] } }],
		stop: [
			{
				args: ["create", "taken"],
				files: { "taken/README.md": "mine\n" },
				expected: { exit: 1, stderr: ["RI-1623"] },
			},
			// What the system refuses is the project's to fix, so it is a stop or a
			// warning, whichever read it was, and never exit 70.
			{
				args: ["create", "file.txt"],
				files: { "file.txt": "a file, where the folder goes\n" },
				expected: { exit: 1, stderr: ["RI-1627"] },
			},
		],
		usage: [{ args: ["create"], expected: { exit: 1, stderr: ["RI-1621"] } }],
		crash: [{ args: ["create", "my-app"], expected: CRASHED }],
	},

	migrate: {
		success: [
			{ args: ["migrate", "tailwind"], files: TAILWIND, expected: { exit: 0, stderr: [] } },
		],
		reported: [
			{
				args: ["migrate", "tailwind"],
				files: { ...TAILWIND, "migration-report.md": "My own notes.\n" },
				expected: { exit: 0, stderr: ["RI-1604"] },
			},
		],
		stop: [
			{
				args: ["migrate", "tailwind"],
				files: { "package.json": JSON.stringify({ name: "app" }) },
				expected: { exit: 1, stderr: ["RI-1624"] },
			},
			{
				args: ["migrate", "tailwind", "--write"],
				files: { ...TAILWIND, "src/index.css.tailwind.bak": "an earlier original\n" },
				expected: { exit: 1, stderr: ["RI-1604"] },
			},
			{
				args: ["migrate", "tailwind", "--css", "src/index.css"],
				files: { ...TAILWIND, "src/index.css": "body {\n\tmargin: 0;\n}\n" },
				expected: { exit: 1, stderr: ["RI-1624"] },
			},
		],
		usage: [{ args: ["migrate", "sass"], expected: { exit: 1, stderr: ["RI-1621"] } }],
		crash: [{ args: ["migrate", "tailwind"], files: TAILWIND, expected: CRASHED }],
	},

	"generate-types": {
		...generateTypes,
		stop: [
			...generateTypes.stop,
			{
				args: ["generate-types"],
				files: {
					...VITE_APP,
					"rainbowindex-env.d.ts": "// mine\n",
					"rainbowindex-env.d.ts.bak": "// an earlier original\n",
				},
				expected: { exit: 1, stderr: ["RI-1604"] },
			},
			{
				args: ["generate-types"],
				files: VITE_APP,
				setup: (root) => mkdirSync(join(root, "rainbowindex-env.d.ts")),
				expected: { exit: 1, stderr: ["RI-1627"] },
			},
		],
	},
	"generate-snapshot": themeCommand("generate-snapshot"),
	"generate-tokens": themeCommand("generate-tokens"),
	"preload-fonts": themeCommand("preload-fonts"),

	scan: {
		success: [
			{ args: ["scan", "src/App.tsx"], files: VITE_APP, expected: { exit: 0, stderr: [] } },
		],
		reported: [
			{
				args: ["scan", "src/App.tsx"],
				files: { "src/App.tsx": `<div className="p-4" />\n${"x".repeat(10_001)}\n` },
				expected: { exit: 0, stderr: ["RI-1411"] },
			},
			// A file the system will not let it read: a warning, and it goes on.
			{
				args: ["scan", "src/App.tsx"],
				files: VITE_APP,
				setup: (root) => chmodSync(join(root, "src/App.tsx"), 0o000),
				expected: { exit: 0, stderr: ["RI-1403"] },
			},
		],
		stop: [{ args: ["scan", "nowhere/**/*.tsx"], expected: { exit: 1, stderr: ["RI-1401"] } }],
		usage: [{ args: ["scan"], expected: { exit: 1, stderr: ["RI-1621"] } }],
		crash: [{ args: ["scan", "src/**"], expected: CRASHED }],
	},
};

/** Every row, named by its command, its ending and its command line. */
const CASES = Object.entries(ROWS).flatMap(([command, endings]) =>
	Object.entries(endings).flatMap(([ending, rows]: [string, readonly Row[]]) =>
		rows.map((row) => [`${command} — ${ending}: ${row.args.join(" ")}`, ending, row] as const),
	),
);

describe("how each command ends: the exit code, and what goes to stderr", () => {
	it.each(CASES)("%s", async (_name, ending, { args, files = {}, setup, expected }) => {
		const root = testProject(files, { perTest: true });
		setup?.(root);
		expect(await runCLI(root, args, ending === "crash")).toEqual(expected);
	});
});
