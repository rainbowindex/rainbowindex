// @ts-check

/**
 * What a measurement reports: the record `measure.mjs` prints, `run.mjs` reads
 * back and folds into a results row, and `table.mjs` renders. One definition of
 * each field and each scenario. A row's `Tasks` are keyed by the scenarios' task
 * names, so renaming a field is a type error at its readers, and `table.mjs`
 * has no empty cell for a task to fall into. How each column is described is
 * the table's (`table.mjs`), not the record's.
 */

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

/** The prefix of the stdout line a measurement child writes its record on. */
const RESULT_PREFIX = "##BENCH##";

/**
 * The timed scenarios, in the order the table shows them: the tinybench task
 * each runs, which names its latency in the record, and the phase that measures
 * it. Each phase runs in a process of its own. `watched` is apart from `warm`
 * because it edits the tree on disk and each engine holds filesystem state
 * across rebuilds, so it must not share a heap with the in-memory phase it is
 * compared against.
 */
export const SCENARIOS = Object.freeze(
	/** @type {const} */ ([
		{ task: "rebuild-watched", phase: "watched" },
		{ task: "rebuild-unchanged", phase: "warm" },
		{ task: "rebuild-incremental", phase: "warm" },
		{ task: "scan", phase: "warm" },
	]),
);

/** @typedef {(typeof SCENARIOS)[number]} Scenario */
/** @typedef {Scenario["task"]} TaskName */
/** @typedef {Scenario["phase"]} TimedPhase */
/** @typedef {"cold" | TimedPhase} Phase */

/** The timed phases, in the order the scenarios name them. */
export const TIMED_PHASES = Object.freeze([...new Set(SCENARIOS.map(({ phase }) => phase))]);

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
 * A timed phase, in a process of its own: the latencies of its own scenarios,
 * by task (`phaseTasks` holds them to that).
 *
 * @typedef {Subject & { phase: TimedPhase; tasks: Partial<Tasks> }} TimedResult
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
 * the tasks of every timed phase, and what it was measured under.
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
 * `tasks`, checked to be exactly the tasks of `scenarios`: a scenario that did
 * not run, or a task that is none of them, throws here rather than reaching a
 * row.
 *
 * @param {readonly Scenario[]} scenarios
 * @param {Readonly<Record<string, TaskResult>>} tasks
 * @param {string} ran What ran them, for the error.
 * @returns {Partial<Tasks>}
 */
function checkTasks(scenarios, tasks, ran) {
	const expected = scenarios.map(({ task }) => /** @type {string} */ (task));
	const got = Object.keys(tasks);
	const missing = expected.filter((task) => !got.includes(task));
	const extra = got.filter((task) => !expected.includes(task));
	if (missing.length > 0 || extra.length > 0) {
		throw new Error(
			`${ran} ran ${got.join(", ") || "nothing"}, and should have run exactly ${expected.join(", ")}`,
		);
	}
	return tasks;
}

/**
 * A timed phase's latencies, checked to be exactly its own scenarios' tasks.
 *
 * @param {TimedPhase} phase
 * @param {Readonly<Record<string, TaskResult>>} tasks
 */
export function phaseTasks(phase, tasks) {
	const own = SCENARIOS.filter((scenario) => scenario.phase === phase);
	return checkTasks(own, tasks, `the ${phase} phase`);
}

/**
 * The latencies of every timed phase together, checked to be exactly every
 * scenario's task: what a row holds.
 *
 * @param {Readonly<Record<string, TaskResult>>} tasks
 * @returns {Tasks}
 */
export function rowTasks(tasks) {
	return /** @type {Tasks} */ (checkTasks(SCENARIOS, tasks, "the timed phases"));
}

/**
 * Prints a record the way `readResult` reads it back.
 *
 * @param {MeasureResult} result
 */
export function writeResult(result) {
	process.stdout.write(`${RESULT_PREFIX}${JSON.stringify(result)}\n`);
}
