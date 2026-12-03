/**
 * The project's package manager: which manager an app uses, the commands that
 * install a package and scaffold a Vite app with it — one table row per
 * manager — and the runner that executes them. What the manifest declares is
 * the project's facts (cli/project-info.ts).
 *
 * `init` installs with one, and `create` scaffolds with one before its `init`,
 * so both read this rather than each reaching into the other's module for it.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { stop } from "../diagnostics.js";
import { errorMessage } from "../io.js";
import type { PackageManifest } from "../json-file.js";

export type PackageManager = "pnpm" | "npm" | "yarn" | "bun";

export interface CommandRunner {
	run(command: string, args: readonly string[], cwd: string): Promise<void>;
}

/** A command to run, as a runner takes it. */
export interface Command {
	readonly command: string;
	readonly args: readonly string[];
}

/** A command as a person would type it. */
export function commandLine({ command, args }: Command): string {
	return `${command} ${args.join(" ")}`;
}

/** What the CLI knows of each manager: how a project says it uses it, and how it is told to install. */
interface Manager {
	/** The lockfiles a project that uses it keeps. */
	readonly lockfiles: readonly string[];
	/** Its verb for adding a package. */
	readonly add: string;
	/** Its flag for a dev dependency. */
	readonly devFlag: string;
	/** Its arguments for scaffolding a Vite app from `template` into `dir`. */
	readonly createVite: (dir: string, template: string) => string[];
}

const createVite = (dir: string, template: string): string[] => [
	"create",
	"vite",
	dir,
	"--template",
	template,
];

const MANAGERS: Readonly<Record<PackageManager, Manager>> = {
	pnpm: { lockfiles: ["pnpm-lock.yaml"], add: "add", devFlag: "-D", createVite },
	yarn: { lockfiles: ["yarn.lock"], add: "add", devFlag: "-D", createVite },
	bun: { lockfiles: ["bun.lock", "bun.lockb"], add: "add", devFlag: "-d", createVite },
	// npm installs with `install`, and `npm create` passes flags on only after `--`.
	npm: {
		lockfiles: ["package-lock.json", "npm-shrinkwrap.json"],
		add: "install",
		devFlag: "-D",
		createVite: (dir, template) => ["create", "vite@latest", dir, "--", "--template", template],
	},
};

/** In the order a signal is read for each: the first a project answers to is its manager. */
const NAMES: readonly PackageManager[] = ["pnpm", "yarn", "bun", "npm"];

/**
 * The runner a real run installs and scaffolds with: the command in the
 * project, its output the terminal's. A command that cannot start, fails, or
 * is stopped by a signal stops the run, with RI-1625; what it printed is above.
 */
export const DEFAULT_RUNNER: CommandRunner = {
	run(command, args, cwd) {
		const shown = commandLine({ command, args });
		return new Promise<void>((resolveRun, rejectRun) => {
			const child = spawn(command, args, {
				cwd,
				stdio: "inherit",
			});
			child.on("error", (err) => {
				rejectRun(stop("RI-1625", `Command "${shown}" couldn't start: ${errorMessage(err)}.`));
			});
			child.on("exit", (code, signal) => {
				if (code === 0) {
					resolveRun();
					return;
				}
				rejectRun(
					stop(
						"RI-1625",
						signal
							? `Command "${command}" terminated by signal ${signal}.`
							: `Command "${shown}" failed with exit code ${code ?? 1}.`,
					),
				);
			});
		});
	},
};

/**
 * Which manager the project at `cwd` uses: its lockfile, then
 * `package.json#packageManager`, then the npm user agent, then npm.
 * `manifest` is the project's `package.json`, as the command read it.
 */
export function detectPackageManager(
	cwd: string,
	env: NodeJS.ProcessEnv,
	manifest: PackageManifest | undefined,
): PackageManager {
	const field = manifest?.packageManager ?? "";
	const agent = env.npm_config_user_agent ?? "";
	return (
		NAMES.find((name) => MANAGERS[name].lockfiles.some((file) => existsSync(resolve(cwd, file)))) ??
		NAMES.find((name) => field.startsWith(`${name}@`)) ??
		NAMES.find((name) => agent.startsWith(`${name}/`)) ??
		"npm"
	);
}

/** The command that installs `packages`, as dev dependencies when `dev` says so. */
export function getInstallCommand(
	packageManager: PackageManager,
	packages: readonly string[],
	{ dev }: { readonly dev: boolean },
): Command {
	const { add, devFlag } = MANAGERS[packageManager];
	return { command: packageManager, args: [add, ...(dev ? [devFlag] : []), ...packages] };
}

/** The command that scaffolds a Vite app from `template` into `dir`. */
export function getCreateCommand(
	packageManager: PackageManager,
	dir: string,
	template: string,
): Command {
	return { command: packageManager, args: MANAGERS[packageManager].createVite(dir, template) };
}
