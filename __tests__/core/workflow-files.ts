/**
 * The files under `.github/` the workflow guards read, each loaded once: every
 * workflow and local action with its path and its text — a YAML loader drops
 * comments, and a pin names its version in one — every job beside the
 * workflow it is in, and the permissions a job runs with. One model of each
 * file, so two suites cannot read one workflow two ways.
 */

import { readRepoFile, readRepoYAML, repoFiles } from "../helpers/checkout/repo.js";

export interface Step {
	name?: string;
	uses?: string;
	with?: Record<string, unknown>;
	run?: string;
}

export interface Job {
	permissions?: Record<string, string>;
	needs?: string | string[];
	/** A job that calls a reusable workflow names it here and has no steps. */
	uses?: string;
	secrets?: unknown;
	steps?: Step[];
	/** What the job passes on to the jobs that need it. */
	outputs?: Record<string, string>;
}

/** A file of the checkout, with its path from the root and its text. */
interface Read {
	file: string;
	text: string;
}

export interface Workflow extends Read {
	on: Record<string, unknown>;
	permissions?: Record<string, string>;
	jobs: Record<string, Job>;
}

export interface Action extends Read {
	runs: { steps?: Step[] };
}

/** One job, beside the workflow it is in and its id there. */
export interface Entry {
	workflow: Workflow;
	id: string;
	job: Job;
}

/** The YAML file `file` of the checkout, loaded, with its path and its text. */
const read = <T>(file: string): T & Read => ({
	...readRepoYAML<T>(file),
	file,
	text: readRepoFile(file),
});

/** Every workflow, by its file. */
export const workflows: readonly Workflow[] = repoFiles(".github/workflows/*.{yml,yaml}").map(
	(file) => read<Omit<Workflow, keyof Read>>(file),
);

/** Every local action, by its `action.yml`. */
export const actions: readonly Action[] = repoFiles(".github/actions/*/action.{yml,yaml}").map(
	(file) => read<Omit<Action, keyof Read>>(file),
);

/** Every job of every workflow. */
export const jobs: readonly Entry[] = workflows.flatMap((workflow) =>
	Object.entries(workflow.jobs).map(([id, job]) => ({ workflow, id, job })),
);

/** The workflow in `file`, a path from the checkout's root. */
export function workflowAt(file: string): Workflow {
	const found = workflows.find((workflow) => workflow.file === file);
	if (found === undefined) throw new Error(`workflowAt(): no workflow at ${file}`);
	return found;
}

/** A job's effective permissions: its own, else the workflow's. */
export const permissionsOf = ({ workflow, job }: Omit<Entry, "id">): Record<string, string> =>
	job.permissions ?? workflow.permissions ?? {};
