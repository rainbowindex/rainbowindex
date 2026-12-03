/**
 * What a command that writes files is going to do, apart from doing it.
 *
 * `init`, `migrate` and the `generate-*` commands each work out a
 * {@link Plan} — the files it writes, the packages it installs, what it has to
 * say — without touching anything, and {@link applyPlan} carries it out: a file
 * that already holds its new text is left alone, a backup already there is never
 * replaced, every write is atomic, installs come last, and a dry run says the
 * same plan in the future tense.
 *
 * Two commands write outside a plan. `build -o` writes its output straight over
 * what is there, as a build does (cli/build-command.ts). `create` runs its scaffold first,
 * since there is nothing to plan against before it, and reads `--dry-run` itself;
 * what it then wires is a plan (cli/vite-setup.ts).
 */

import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { type Diagnostic, DiagnosticError, stop } from "../diagnostics.js";
import { folderFor, writeFileAtomic } from "./atomic-write.js";
import type { CliContext } from "./context.js";
import { fileStop } from "./file-stop.js";
import { type Command, commandLine } from "./package-manager.js";
import { type Said, tell } from "./say.js";

export interface FileEdit {
	/** The file, absolute. Folders on the way to it are created. */
	readonly path: string;
	/** Its new text. */
	readonly content: string;
	/** What is said as it is written, or would be. */
	readonly said: readonly Said[];
	/** What is said instead when the file holds `content` already, when anything is. */
	readonly unchanged?: Said;
	/**
	 * Where what the file holds is kept before it is replaced. A file already
	 * there is never replaced — it may be the only copy of an earlier original —
	 * so the whole plan stops, before anything is written, with `taken` (RI-1604).
	 */
	readonly backup?: { readonly path: string; readonly taken: Diagnostic };
}

export interface Install extends Command {
	readonly cwd: string;
	readonly said: Said;
}

/**
 * How `init` plans an install, for `create`'s `init` as for its own:
 * "Installing `what`" as `install` runs in the project, "Would install
 * `what`" on a dry run — `what` being the packages as the person reads them,
 * the names or what they are to the project. Offline, nothing is run: the plan
 * says the command to run by hand instead, once everything else is done — and
 * a dry run says that the install would be left to the person, with that
 * command, not that it would run.
 */
export function installPlan(
	install: Command,
	{ cwd, offline }: Pick<CliContext, "cwd" | "offline">,
	what: string,
): Plan {
	if (offline) {
		return plan({
			after: [
				tell(
					"RI_OFFLINE is set; run:",
					"leave the install to you, as RI_OFFLINE is set:",
					commandLine(install),
				),
			],
		});
	}
	return plan({ installs: [{ ...install, cwd, said: tell("Installing", "install", what) }] });
}

export interface Plan {
	/** Said before anything is done: what the command found. */
	readonly notes: readonly Said[];
	readonly edits: readonly FileEdit[];
	/**
	 * Run once every file is written: an install is the step most likely to
	 * fail for reasons of its own, and the files are right by then.
	 */
	readonly installs: readonly Install[];
	/** Said once everything is done: what is left to the person. */
	readonly after: readonly Said[];
}

/** A plan of the parts given, each part it is not given empty. */
export function plan({ notes = [], edits = [], installs = [], after = [] }: Partial<Plan>): Plan {
	return { notes, edits, installs, after };
}

/**
 * `--dry-run`: say the plan in the future tense, and carry out none of it.
 * Every command that plans takes it — the command table gives it them
 * (`planned`, cli/commands.ts) — and it is the runner's to read
 * ({@link runPlan}), never a planner's, so a plan is the same however it is
 * said.
 */
export interface DryRun {
	dryRun: boolean;
}

/**
 * Carry out `plan` in the project `context` runs in, saying each step as it is
 * taken — or, on a dry run, say each step it would take and take none, through
 * the context's terminal: a line to stdout, a diagnostic as a diagnostic. Stops before
 * anything is said or written with RI-1627 when two edits name one file, since
 * the second would lose the first, and with the backup's `taken` when a backup
 * is taken.
 */
export async function applyPlan(
	plan: Plan,
	context: CliContext,
	{ dryRun = false }: Partial<DryRun> = {},
): Promise<void> {
	const speak = (line: Said): void => {
		if ("diagnostic" in line) context.out.report(line.diagnostic);
		else context.out.line(dryRun ? line.planned : line.done);
	};

	const paths = new Set<string>();
	for (const { path } of plan.edits) {
		if (paths.has(path)) {
			throw stop("RI-1627", `Two steps of this command write "${path}". Nothing was written.`);
		}
		paths.add(path);
	}

	const writing: FileEdit[] = [];
	const unchanged: Said[] = [];
	for (const edit of plan.edits) {
		if ((await context.read(edit.path)) !== edit.content) writing.push(edit);
		else if (edit.unchanged !== undefined) unchanged.push(edit.unchanged);
	}
	// Every backup is checked before anything is said or written, so a plan that
	// stops on one says only why, and has written nothing at all.
	for (const { backup } of writing) {
		if (backup !== undefined && existsSync(backup.path)) throw new DiagnosticError(backup.taken);
	}
	for (const line of [...plan.notes, ...unchanged]) speak(line);

	for (const edit of writing) {
		for (const line of edit.said) speak(line);
		if (dryRun) continue;
		const { backup } = edit;
		const original = backup === undefined ? null : await context.read(edit.path);
		if (backup !== undefined && original !== null) {
			await writeFile(backup.path, original, { flag: "wx" }).catch((err: unknown) => {
				throw fileStop(backup.path, err);
			});
		}
		await folderFor(edit.path);
		await writeFileAtomic(edit.path, edit.content);
	}

	for (const install of plan.installs) {
		speak(install.said);
		if (!dryRun) await context.runner.run(install.command, install.args, install.cwd);
	}
	for (const note of plan.after) speak(note);
}

/**
 * Works out a command's plan and carries it out, or only says it on a dry run
 * (`--dry-run`): what a planned command runs, from the command table
 * (cli/commands.ts). The planner is handed the options it plans from; whether the
 * run is a dry one is read here.
 */
export async function runPlan<O extends object>(
	plan: (opts: O, context: CliContext) => Promise<Plan>,
	opts: NoInfer<O> & DryRun,
	context: CliContext,
): Promise<void> {
	await applyPlan(await plan(opts, context), context, { dryRun: opts.dryRun });
}
