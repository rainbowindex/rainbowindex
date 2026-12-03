/**
 * Supply-chain guards for `.github/workflows` and the local actions in
 * `.github/actions`.
 *
 * The repository already hardens its npm dependencies — `minimumReleaseAge` and
 * `trustPolicy` in `pnpm-workspace.yaml`, a lockfile CI installs with
 * `--frozen-lockfile`. The workflows are the other half of that surface: a job
 * token that can push to main must not be handed to a devDependency's code, and
 * a `uses:` must not point at a tag its author can move under us.
 *
 * So these tests read the workflow files and assert the properties that keep a
 * credential away from code we did not write, and a release behind the checks:
 *
 *   1. every workflow is read-only by default, and a write token is asked for
 *      job by job;
 *   2. a job holding a write permission installs nothing and runs no dependency
 *      — `npm view` and `npm publish --ignore-scripts` are the only package
 *      manager calls it may make, and every action it uses is a first-party
 *      `actions/*` one;
 *   3. every `uses:` of another repository is pinned to a full commit SHA, with
 *      the version tag in a trailing comment so the pin is auditable and
 *      updatable (a `./` one is this commit's own file);
 *   4. a checkout leaves the token in `.git/config` only in the job that pushes;
 *   5. no `${{ … }}` is interpolated into a `run:` body, where it is
 *      substituted before bash sees a quote;
 *   6. release.yml publishes nothing CI's own workflow has not passed: it calls
 *      ci.yml as a job and every other job needs that one, but for the jobs
 *      the gate itself waits on, which hold no write token and publish
 *      nothing.
 */

import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { readRepoFile, repoFiles } from "../helpers/repo.js";

/** js-yaml ships no types, and only `load` is read. */
const { load } = createRequire(import.meta.url)("js-yaml") as { load(text: string): unknown };

interface Step {
	name?: string;
	uses?: string;
	with?: Record<string, unknown>;
	run?: string;
}

interface Job {
	permissions?: Record<string, string>;
	needs?: string | string[];
	/** A job that calls a reusable workflow names it here and has no steps. */
	uses?: string;
	secrets?: unknown;
	steps?: Step[];
}

interface Workflow {
	file: string;
	text: string;
	on: Record<string, unknown>;
	permissions?: Record<string, string>;
	jobs: Record<string, Job>;
}

interface Action {
	file: string;
	text: string;
	runs: { steps?: Step[] };
}

/** A YAML file of the checkout, loaded, with its path from the root and its text. */
const read = <T>(file: string): T & { file: string; text: string } => {
	const text = readRepoFile(file);
	return { ...(load(text) as T), file, text };
};

const WORKFLOW_FILES = repoFiles(".github/workflows/*.{yml,yaml}");
const ACTION_FILES = repoFiles(".github/actions/*/action.{yml,yaml}");

const workflows = WORKFLOW_FILES.map((file) => read<Omit<Workflow, "file" | "text">>(file));
const actions = ACTION_FILES.map((file) => read<Omit<Action, "file" | "text">>(file));

interface Entry {
	workflow: Workflow;
	id: string;
	job: Job;
}

const jobs: Entry[] = workflows.flatMap((workflow) =>
	Object.entries(workflow.jobs).map(([id, job]) => ({ workflow, id, job })),
);

/** A job's effective permissions: its own, else the workflow's. */
const permissionsOf = ({ workflow, job }: Entry): Record<string, string> =>
	job.permissions ?? workflow.permissions ?? {};

const writesOf = (entry: Entry): string[] =>
	Object.entries(permissionsOf(entry))
		.filter(([, access]) => access === "write")
		.map(([scope]) => scope);

const label = ({ workflow, id }: Entry): string => `${workflow.file}#${id}`;

/** Every step a file runs, each with where it is, for messages. */
const steps: Array<{ where: string; step: Step }> = [
	...jobs.flatMap((entry) =>
		(entry.job.steps ?? []).map((step) => ({ where: label(entry), step })),
	),
	...actions.flatMap(({ file, runs }) => (runs.steps ?? []).map((step) => ({ where: file, step }))),
];

/** The `uses:` each workflow job and action step names, by the file it is in. */
const usesIn = (file: string): string[] => [
	...jobs
		.filter((entry) => entry.workflow.file === file)
		.flatMap(({ job }) => (job.uses ? [job.uses] : [])),
	...steps
		.filter(({ where }) => where === file || where.startsWith(`${file}#`))
		.flatMap(({ step }) => (step.uses ? [step.uses] : [])),
];

describe(".github — supply-chain hardening", () => {
	it("reads every workflow and local action", () => {
		expect(workflows.length).toBeGreaterThan(0);
		for (const workflow of workflows) {
			expect(Object.keys(workflow.jobs ?? {}).length, `${workflow.file}: no jobs`).toBeGreaterThan(
				0,
			);
		}
		for (const action of actions) {
			expect(action.runs?.steps?.length, `${action.file}: no steps`).toBeGreaterThan(0);
		}
	});

	it("is read-only by default in every workflow", () => {
		for (const workflow of workflows) {
			expect(
				workflow.permissions,
				`${workflow.file}: declare a top-level "permissions: contents: read" — without one a job inherits ` +
					"whatever the repository default is, which may be a token that can push to main",
			).toEqual({ contents: "read" });
		}
	});

	it("pins every action of another repository to a full commit SHA with its version in a comment", () => {
		let pinned = 0;
		for (const { file, text } of [...workflows, ...actions]) {
			// A YAML loader drops comments, so the version a pin names is read from
			// the line it is on — and every `uses:` the loader read must be on one.
			const lines = [...text.matchAll(/^\s*(?:- )?uses:\s*(\S+)(?:\s+#\s*(\S+))?/gm)];
			expect(
				usesIn(file).filter((uses) => !lines.some((line) => line[1] === uses)),
				`${file}: a uses: written in a form this line scan cannot read`,
			).toEqual([]);
			for (const [, uses, comment] of lines) {
				// `./` is a file of this repository, at the commit being run.
				if (uses.startsWith("./")) continue;
				pinned++;
				expect(
					uses,
					`${file}: ${uses}: pin to a 40-character commit SHA, not a tag a maintainer can move`,
				).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
				expect(
					comment,
					`${file}: ${uses}: name the pinned version in a trailing comment (e.g. "# v5.1.0") so the pin can be reviewed and updated`,
				).toMatch(/^v\d+(\.\d+)*$/);
			}
		}
		expect(pinned).toBeGreaterThan(0);
	});

	it("keeps installs and dependency code out of every job holding a write permission", () => {
		const credentialed = jobs.filter((entry) => writesOf(entry).length > 0);
		expect(credentialed.length).toBeGreaterThan(0);
		for (const entry of credentialed) {
			const where = `${label(entry)} holds ${writesOf(entry).join(", ")}: write`;
			// A called workflow or a local action runs whatever it holds, so only a
			// first-party action may run beside a write token.
			for (const uses of [entry.job.uses, ...(entry.job.steps ?? []).map((s) => s.uses)]) {
				if (uses === undefined) continue;
				expect(
					uses,
					`${where} and uses ${uses}. Only first-party actions/* may run beside a write token.`,
				).toMatch(/^actions\//);
			}
			for (const step of entry.job.steps ?? []) {
				const run = step.run ?? "";
				expect(
					run,
					`${where} and installs dependencies — move that work to a read-only job`,
				).not.toMatch(/\b(?:pnpm|yarn|npx)\b|\bnpm (?:install|ci|run|exec|dlx)\b/);
				if (/\bnpm publish\b/.test(run)) {
					expect(run, `${where} and runs npm publish without --ignore-scripts`).toMatch(
						/--ignore-scripts/,
					);
				}
			}
		}
	});

	it("does not leave the job token in .git/config unless the job pushes", () => {
		for (const entry of jobs) {
			const own = entry.job.steps ?? [];
			// Only a job that writes history has any use for the credential
			// checkout stores; no job here does today.
			if (own.some((step) => /\bgit push\b/.test(step.run ?? ""))) continue;
			for (const step of own) {
				if (!step.uses?.startsWith("actions/checkout@")) continue;
				expect(
					step.with?.["persist-credentials"],
					`${label(entry)}: set "persist-credentials: false" — this job does not push, so it has no use for a token in .git/config`,
				).toBe(false);
			}
		}
	});

	it("never interpolates an expression into a run: body", () => {
		for (const { where, step } of steps) {
			expect(
				step.run ?? "",
				`${where} step "${step.name ?? step.uses}": a \${{ }} in a run: body is ` +
					"substituted before bash sees a quote. Pass the value through env: and quote it.",
			).not.toContain("${{");
		}
	});
});

describe(".github — the release gate", () => {
	const ci = workflows.find((w) => w.file === ".github/workflows/ci.yml");
	const release = workflows.find((w) => w.file === ".github/workflows/release.yml");

	it("is CI's own workflow, called whole by release.yml", () => {
		expect(ci?.on, "ci.yml must be callable for release.yml to run it").toHaveProperty(
			"workflow_call",
		);
		const gates = Object.entries(release?.jobs ?? {}).filter(
			([, job]) => job.uses === "./.github/workflows/ci.yml",
		);
		expect(
			gates.map(([id]) => id),
			"release.yml must call ci.yml as one job — a second list of checks drifts from the first",
		).toHaveLength(1);
		const [, gate] = gates[0];
		// The gate runs every devDependency's code; it has no use for a secret.
		expect(gate.secrets, "pass the gate no secrets").toBeUndefined();
	});

	const all = release?.jobs ?? {};
	const gate = Object.keys(all).find((id) => all[id].uses === "./.github/workflows/ci.yml") ?? "";
	const needs = (id: string): string[] => [all[id]?.needs ?? []].flat();
	const upstream = (id: string, seen = new Set<string>()): Set<string> => {
		for (const need of needs(id)) {
			if (seen.has(need)) continue;
			seen.add(need);
			upstream(need, seen);
		}
		return seen;
	};
	/** The jobs the gate waits on: release.yml's plan, which asks what is pending. */
	const before = upstream(gate);

	it("is needed, directly or not, by every job in release.yml it does not wait on", () => {
		const ungated = Object.keys(all).filter(
			(id) => id !== gate && !before.has(id) && !upstream(id).has(gate),
		);
		expect(ungated, "these jobs can run before CI's gate has passed").toEqual([]);
	});

	it("waits only on jobs that hold no write token and publish nothing", () => {
		for (const id of before) {
			const job = all[id];
			const writes = Object.entries(job.permissions ?? release?.permissions ?? {}).filter(
				([, access]) => access === "write",
			);
			expect(writes, `release.yml#${id} runs before the gate and holds a write token`).toEqual([]);
			for (const step of job.steps ?? []) {
				expect(step.run ?? "", `release.yml#${id} runs before the gate and publishes`).not.toMatch(
					/\bnpm publish\b|\bgh release (?:create|upload|edit)\b/,
				);
			}
		}
	});
});
