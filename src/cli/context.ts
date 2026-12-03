/**
 * What a command runs with: the project's folder, the ways out of the process —
 * child processes and the terminal — and what it reads of the project,
 * each read once: the text of a file a plan reads and writes, the project's
 * facts (its manifest, manager and the paths probed at its root).
 *
 * Built by the run (`Invocation.run`, cli/args.ts), again for the app `create`
 * scaffolds ({@link CliContext.at}), and by a test with fakes, and handed to every
 * command and planner as a required argument, so a test that fakes one part does
 * not read the real thing for another.
 *
 * What it does not hold is read where it is used, on purpose: the sources `scan`
 * and `migrate` read, each once, and too many to keep (cli/scan.ts); the
 * lockfiles, which only the manager's detection asks about (package-manager.ts);
 * the listing of the root `migrate` reads a Tailwind config's name from
 * (cli/migrate.ts); and the stylesheet lookup, which is the engine's
 * (project/css-files.ts).
 */

import { readFile } from "node:fs/promises";
import { errorCode } from "../io.js";
import { createNodeImportResolver } from "../project/resolve-import.js";
import type { ImportResolver } from "../project/resolver.js";
import type { Report } from "../report.js";
import { isOffline } from "../runtime.js";
import { fileStop } from "./file-stop.js";
import { type CommandRunner, DEFAULT_RUNNER, type PackageManager } from "./package-manager.js";
import { displayPath } from "./paths.js";
import { type ProjectFacts, readProjectFacts } from "./project-info.js";
import { speakingTo, type Stdio, type Terminal, terminal } from "./say.js";

export interface CliContext {
	/** The folder the command runs in: the project. */
	readonly cwd: string;
	/** What runs an install or a scaffold. */
	readonly runner: CommandRunner;
	/** `RI_OFFLINE`: nothing is fetched, and an install is left to the person. */
	readonly offline: boolean;
	/** Where the run speaks: its diagnostics, and every line it prints (say.ts). */
	readonly out: Terminal;
	/**
	 * A fresh {@link out}, for a command that says its diagnostics over — a
	 * watch rebuild, which says its warnings again — or sets them in under what
	 * they are about, as `scan` does under each file. Each is a new
	 * `terminal(indent)` (say.ts), printing to the run's stdio; a test that
	 * hands in its own `report` hears every diagnostic through it.
	 */
	terminal(indent?: string): Terminal;
	/**
	 * What `path` holds, or `null` when nothing is there; anything else that
	 * stops the read stops the command, with RI-1627. Read once per run, so a
	 * planner and the plan's apply see one text.
	 */
	read(path: string): Promise<string | null>;
	/**
	 * What the file at `path` holds, for a path just found to be there: {@link read},
	 * and RI-1627 when it has gone since.
	 */
	readFound(path: string): Promise<string>;
	/** The project's manifest, package manager and root probes, read once (cli/project-info.ts). */
	project(): ProjectFacts;
	/** How a stylesheet the command reads finds its imports: from the project, as the compiler does. */
	readonly imports: ImportResolver;
	/** `path` as the CLI prints it: from the project, with forward slashes. */
	show(path: string): string;
	/** A context of its own for the project at `folder`: this one's parts, and `parts` over them. */
	at(folder: string, parts?: ContextParts): CliContext;
	/**
	 * This context, speaking through `out` — a watch rebuild's fresh terminal —
	 * and sharing everything else it has read.
	 */
	speaking(out: Terminal): CliContext;
}

/** What a test hands in place of the real thing; whatever it leaves out is the process's own. */
export interface ContextParts {
	readonly env?: NodeJS.ProcessEnv;
	readonly runner?: CommandRunner;
	/**
	 * Where every terminal of the run prints, in place of the process's stdout
	 * and stderr: what a test reads back, each line as the terminal printed it.
	 */
	readonly stdio?: Stdio;
	/** Where the diagnostics go, in place of the terminal; the lines still go to {@link stdio}. */
	readonly report?: Report;
	/** The manager to install with, in place of detecting it. */
	readonly packageManager?: PackageManager;
}

/** What a context and the ones {@link CliContext.speaking} makes of it read once between them. */
interface Shared {
	readonly reads: Map<string, Promise<string | null>>;
	facts?: ProjectFacts;
	readonly imports: ImportResolver;
}

/** The context a run in `cwd` has: the process's own, with any part a caller hands in instead. */
export function cliContext(cwd: string, parts: ContextParts = {}): CliContext {
	const { report, stdio } = parts;
	const out = report === undefined ? terminal("", stdio) : speakingTo(report, stdio);
	return contextOf(cwd, parts, out, {
		reads: new Map(),
		imports: createNodeImportResolver({ cwd }),
	});
}

function contextOf(cwd: string, parts: ContextParts, out: Terminal, shared: Shared): CliContext {
	const env = parts.env ?? process.env;
	const read = (path: string): Promise<string | null> => {
		let text = shared.reads.get(path);
		if (text === undefined) {
			text = textOf(path);
			shared.reads.set(path, text);
		}
		return text;
	};
	return {
		cwd,
		runner: parts.runner ?? DEFAULT_RUNNER,
		offline: isOffline(env),
		out,
		terminal: (indent) => (parts.report === undefined ? terminal(indent, parts.stdio) : out),
		read,
		async readFound(path) {
			const text = await read(path);
			if (text === null) throw fileStop(path, "it isn't there any more", "read");
			return text;
		},
		show: (path) => displayPath(cwd, path),
		// The manager is the new folder's to detect, unless `more` names one.
		at: (folder, more = {}) =>
			cliContext(folder, {
				env: parts.env,
				runner: parts.runner,
				stdio: parts.stdio,
				report: out,
				...more,
			}),
		speaking: (speaker) => contextOf(cwd, parts, speaker, shared),
		project() {
			shared.facts ??= readProjectFacts(cwd, { env, packageManager: parts.packageManager });
			return shared.facts;
		},
		imports: shared.imports,
	};
}

async function textOf(path: string): Promise<string | null> {
	try {
		return await readFile(path, "utf8");
	} catch (err) {
		if (errorCode(err) === "ENOENT") return null;
		throw fileStop(path, err, "read");
	}
}
