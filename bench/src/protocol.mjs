// @ts-check

/**
 * What a measurement reports: the scenarios it times, the record a measurement
 * child prints, and the results row the records of one (engine, size) pair are
 * folded into. One definition of each field and each scenario. A row's `Tasks`
 * are keyed by the scenarios' task names, so renaming a field is a type error at
 * its readers, and a table has no empty cell for a task to fall into. How each
 * column is described is the table's, not the record's.
 */

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./harness.mjs").Tier} Tier */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

/** The prefix of the stdout line a measurement child writes its record on. */
const RESULT_PREFIX = "##BENCH##";

/**
 * The timed scenarios, in the order the table shows them: the tinybench task
 * each runs, which names its latency in the record; the tier it is measured
 * on (`harness.mjs`); what it times, the session's `build` or its `scan`; and
 * whether each iteration first saves an edit to the tree (`edits`). An edit is
 * staged outside the timed window: writing a file is the editor's cost, not
 * the compiler's, and a constant of a few milliseconds that would be a bigger
 * share of the fast engines' figures than of the slow ones'. A measurement is one phase, in a process of its own: the
 * cold build, or one tier's scenarios. The watched tier is apart from the
 * library tier because it edits the tree on disk and each engine holds
 * filesystem state across rebuilds, so it must not share a heap with the
 * in-memory tier it is compared against.
 */
export const SCENARIOS = Object.freeze(
	/** @satisfies {readonly { task: string; tier: Tier; times: "build" | "scan"; edits: boolean }[]} */ (
		/** @type {const} */ ([
			{ task: "rebuild-watched", tier: "watched", times: "build", edits: true },
			{ task: "rebuild-unchanged", tier: "library", times: "build", edits: false },
			{ task: "rebuild-incremental", tier: "library", times: "build", edits: true },
			{ task: "scan", tier: "library", times: "scan", edits: false },
		])
	),
);

/** @typedef {(typeof SCENARIOS)[number]} Scenario */
/** @typedef {Scenario["task"]} TaskName */
/** @typedef {"cold" | Tier} Phase */

/** The tiers the scenarios are measured on, in the order the scenarios name them. */
export const TIMED_TIERS = Object.freeze([...new Set(SCENARIOS.map(({ tier }) => tier))]);

/**
 * One task's latency, from tinybench.
 *
 * @typedef {object} TaskResult
 * @property {number} meanMs
 * @property {number} medianMs
 * @property {number} p99Ms
 * @property {number} samples
 * @property {number} rmeMs
 */

/** @typedef {Record<TaskName, TaskResult>} Tasks Task name → its latency, for every scenario. */

/**
 * What every record names: which engine, at which version, over which tree.
 *
 * @typedef {object} Subject
 * @property {EngineId} engine
 * @property {string} label
 * @property {string} version
 * @property {SizeId} size
 */

/**
 * A cold build, in a process of its own.
 *
 * @typedef {object} ColdFields
 * @property {"cold"} phase
 * @property {number} coldMs
 * @property {number} files
 * @property {number} sourceBytes
 * @property {number} cssBytes
 * @property {number} minifiedBytes
 * @property {number} covered Ground-truth classes the engine emitted a rule for.
 * @property {number} coverageOf Distinct classes in the fixture tree.
 * @property {number} maxRssKb
 */

/** @typedef {Subject & ColdFields} ColdResult */

/**
 * One tier's scenarios, in a process of its own: their latencies, by task.
 *
 * @typedef {Subject & { phase: Tier; tasks: Partial<Tasks> }} TimedResult
 */

/** @typedef {ColdResult | TimedResult} MeasureResult */

/**
 * The machine a row was measured on.
 *
 * @typedef {object} Environment
 * @property {string} node
 * @property {string} platform
 * @property {string} arch
 * @property {string} cpu
 * @property {number} cpus
 */

/**
 * A results row, one line of `results/<date>.jsonl`: the fastest cold sample,
 * the tasks of every tier, and what it was measured under.
 *
 * @typedef {Subject & Omit<ColdFields, "phase"> & {
 *   date: string;
 *   coldRuns: number;
 *   env: Environment;
 *   tasks: Tasks;
 * }} BenchRow
 */

/**
 * A results row of the CLI tier, one line of `results/<date>.cli.jsonl`: one
 * shipped command, timed from spawn to exit over `runs` runs, the size of the
 * stylesheet it wrote (`outputBytes`), and what it was measured under. `method`
 * says how `ms` was taken: hyperfine's mean, or the fastest of the harness's
 * own spawns. Rows of two methods do not compare.
 *
 * @typedef {Subject & {
 *   date: string;
 *   ms: number;
 *   method: "hyperfine-mean" | "spawn-min";
 *   runs: number;
 *   outputBytes: number;
 *   env: Environment;
 * }} CliRow
 */

/**
 * The record a measurement child printed.
 *
 * @param {string} stdout
 * @returns {MeasureResult | null} Null when it printed none.
 */
export function readResult(stdout) {
	const line = stdout.split("\n").find((l) => l.startsWith(RESULT_PREFIX));
	return line === undefined ? null : JSON.parse(line.slice(RESULT_PREFIX.length));
}

/**
 * The latencies of every tier together, checked to be exactly every scenario's
 * task: what a row holds. A scenario that did not run, or a task that is none of
 * them, throws here rather than reaching a row.
 *
 * @param {Readonly<Record<string, TaskResult>>} tasks
 * @returns {Tasks}
 */
export function rowTasks(tasks) {
	const expected = SCENARIOS.map(({ task }) => /** @type {string} */ (task));
	const got = Object.keys(tasks);
	const missing = expected.filter((task) => !got.includes(task));
	const extra = got.filter((task) => !expected.includes(task));
	if (missing.length > 0 || extra.length > 0) {
		throw new Error(
			`the timed phases ran ${got.join(", ") || "nothing"}, and should have run exactly ${expected.join(", ")}`,
		);
	}
	return /** @type {Tasks} */ (tasks);
}

/**
 * Prints a record the way `readResult` reads it back.
 *
 * @param {MeasureResult} result
 */
export function writeResult(result) {
	process.stdout.write(`${RESULT_PREFIX}${JSON.stringify(result)}\n`);
}
