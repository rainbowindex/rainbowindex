// @ts-check

/**
 * Measure one (engine, size) pair, in a process of its own.
 *
 * Isolation is the point. A cold build is only cold once per process — every
 * engine memoizes something at module scope — so the orchestrator spawns this
 * script afresh for each cold sample. Peak RSS likewise only means anything
 * when one engine is the sole occupant of the heap.
 *
 *   node src/measure.mjs --engine=<engine> --size=<size> [--phase=<phase>]
 *     [--warmup-ms=250] [--bench-ms=1000]
 *
 * `--engine` and `--size` must be given. `--phase` is `cold` when it is not, or
 * one of the timed phases `protocol.mjs` defines. Emits one record on stdout.
 *
 * The `watched` phase is separate from `warm` because it needs the tree on
 * disk rather than in memory: it measures each engine's real watch path, and
 * some engines reach that path only through the filesystem.
 */

import { transform } from "lightningcss";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { isMain } from "../../scripts/lib/repo.mjs";
import { choiceOption, numberOption, positiveOption, readOptions } from "./cli.mjs";
import { ENGINE_IDS } from "./engines/index.mjs";
import { ensureFixtures } from "./fixtures.mjs";
import { loadEngine, openSession } from "./harness.mjs";
import { phaseTasks, SCENARIOS, TIMED_PHASES, writeResult } from "./protocol.mjs";
import { collectTasks, timedBench } from "./tasks.mjs";
import { fixtureClasses, SIZE_IDS, sourceBytes } from "./tree.mjs";

/** @typedef {import("./harness.mjs").LoadedEngine} LoadedEngine */
/** @typedef {import("./harness.mjs").Session} Session */
/** @typedef {import("./protocol.mjs").ColdResult} ColdResult */
/** @typedef {import("./protocol.mjs").Phase} Phase */
/** @typedef {import("./protocol.mjs").Subject} Subject */
/** @typedef {import("./protocol.mjs").TaskName} TaskName */
/** @typedef {import("./protocol.mjs").TimedPhase} TimedPhase */
/** @typedef {import("./protocol.mjs").TimedResult} TimedResult */

/**
 * What one measurement is of, and how long its timed phase runs for.
 *
 * @typedef {object} Context
 * @property {LoadedEngine} engine
 * @property {string} dir The fixture tree.
 * @property {Subject} subject What the record names.
 * @property {number} warmupMs
 * @property {number} benchMs
 */

/**
 * What a scenario runs: `fn` is the timed window, and `beforeEach` stages the
 * iteration outside it.
 *
 * @typedef {{ fn: () => unknown; options?: { beforeEach(): void | Promise<void> } }} Run
 */

/**
 * Minify with one minifier for every engine, so the byte counts compare.
 *
 * @param {string} css
 */
export function minifiedBytes(css) {
	const { code } = transform({
		filename: "out.css",
		code: Buffer.from(css),
		minify: true,
		// Targets matter: a browserslist that permits nesting leaves nested rules
		// unflattened for one engine and not another. Pin one modern baseline.
		targets: { chrome: 111 << 16, firefox: 113 << 16, safari: (16 << 16) | (4 << 8) },
	});
	return code.length;
}

/**
 * A cold build, timed, and what it built: its size and its coverage of the
 * tree's classes.
 *
 * @param {Pick<Context, "engine" | "dir" | "subject">} context
 * @returns {Promise<ColdResult>}
 */
export async function measureCold({ engine, dir, subject }) {
	// Reading the tree off disk, constructing the engine, and the first build.
	// The adapter's import has already happened: `loadEngine` says why it is
	// left out.
	const t0 = performance.now();
	const setup = await engine.setup(dir);
	const built = await (await engine.adapter.createEngine(setup)).build(setup.sources);
	const coldMs = performance.now() - t0;

	const truth = await fixtureClasses(dir);
	return {
		...subject,
		phase: "cold",
		coldMs,
		files: setup.sources.length,
		sourceBytes: sourceBytes(setup.sources),
		cssBytes: Buffer.byteLength(built.css),
		minifiedBytes: minifiedBytes(built.css),
		covered: truth.filter((name) => hasRuleFor(built.css, name)).length,
		coverageOf: truth.length,
		// Read last: maxRSS is a high-water mark, so it must include the build.
		maxRssKb: process.resourceUsage().maxRSS,
	};
}

/**
 * A timed phase's setup, up to the first timed iteration: the session its
 * scenarios run over, opened and proven on the tier the phase measures, and
 * what each of its scenarios runs, by task.
 *
 * @typedef {(context: Pick<Context, "engine" | "dir">) => Promise<{
 *   session: Session;
 *   runs: Partial<Record<TaskName, Run>>;
 * }>} Stage
 */

/** @type {Record<TimedPhase, Stage>} */
const STAGES = {
	async watched({ engine, dir }) {
		// Measured against the filesystem. Every engine here runs the code path
		// its own watch mode runs, is told which file changed, and is free to use
		// whatever incremental machinery it ships; the harness only guarantees
		// they are all told the same thing about the same edit.
		const session = await openSession(engine, dir, "watched");
		return {
			session,
			runs: {
				"rebuild-watched": {
					fn: () => session.build(),
					// The edit is staged outside the timed window. Writing a file is the
					// editor's cost, not the compiler's, and it is a constant of a few
					// milliseconds — inside the window it would be a bigger share of the
					// fast engines' figures than of the slow ones'.
					options: { beforeEach: () => session.edit() },
				},
			},
		};
	},
	async warm({ engine, dir }) {
		// Warm the engine the way a dev server is warm when you save a file. The
		// session edits its own copy of the tree between builds; one file's
		// classes change on every iteration, so no iteration but the first can be
		// served from a cache keyed on what it has already compiled. The same file,
		// and the same edits, as the watched phase.
		const session = await openSession(engine, dir, "library");
		return {
			session,
			runs: {
				"rebuild-unchanged": { fn: () => session.build() },
				"rebuild-incremental": {
					fn: () => session.build(),
					options: { beforeEach: () => session.edit() },
				},
				scan: { fn: () => session.scan() },
			},
		};
	},
};

/**
 * A timed phase's scenarios, each the latency of its task.
 *
 * @param {Context} context
 * @param {TimedPhase} timedPhase
 * @returns {Promise<TimedResult>}
 */
export async function measureTimed(context, timedPhase) {
	const bench = timedBench(context);
	const { session, runs } = await STAGES[timedPhase](context);
	try {
		// In the order the scenarios are listed, which is the order tinybench runs
		// them in. A scenario the stage has no run for, or a run for another
		// phase's scenario, fails `phaseTasks` below.
		for (const { task } of SCENARIOS) {
			const run = runs[task];
			if (run !== undefined) bench.add(task, run.fn, run.options);
		}
		await bench.run();
	} finally {
		await session.close();
	}
	return {
		...context.subject,
		phase: timedPhase,
		tasks: phaseTasks(timedPhase, collectTasks(bench)),
	};
}

async function main() {
	const { values } = readOptions({
		engine: { type: "string", required: true },
		size: { type: "string", required: true },
		phase: { type: "string", default: "cold" },
		"warmup-ms": { type: "string", default: "250" },
		"bench-ms": { type: "string", default: "1000" },
	});
	/** @type {Phase} */
	const phase = choiceOption(values.phase, "phase", ["cold", ...TIMED_PHASES]);
	const warmupMs = numberOption(values["warmup-ms"], "warmup-ms");
	const benchMs = positiveOption(values["bench-ms"], "bench-ms");
	const size = choiceOption(values.size, "size", SIZE_IDS);

	const engine = await loadEngine(choiceOption(values.engine, "engine", ENGINE_IDS));
	const { dir } = await ensureFixtures(size);
	const subject = { engine: engine.id, label: engine.label, version: engine.version, size };
	/** @type {Context} */
	const context = { engine, dir, subject, warmupMs, benchMs };
	writeResult(phase === "cold" ? await measureCold(context) : await measureTimed(context, phase));
}

if (isMain(import.meta.url)) await main();
