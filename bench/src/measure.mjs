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
 * a tier, which times that tier's scenarios (`protocol.mjs`). Emits one record
 * on stdout.
 */

import { transform } from "lightningcss";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { isMain } from "../../scripts/lib/repo.mjs";
import { choice, number, positive, readArgs } from "./cli.mjs";
import { ENGINE_IDS, engineSubject } from "./engines/index.mjs";
import { ensureFixtures } from "./fixtures.mjs";
import { loadEngine, openSession } from "./harness.mjs";
import { SCENARIOS, TIMED_TIERS, writeResult } from "./protocol.mjs";
import { collectTasks, timedBench } from "./tasks.mjs";
import { fixtureClasses, SIZE_IDS, sourceBytes } from "./tree.mjs";

/** @typedef {import("./harness.mjs").LoadedEngine} LoadedEngine */
/** @typedef {import("./harness.mjs").Tier} Tier */
/** @typedef {import("./protocol.mjs").ColdResult} ColdResult */
/** @typedef {import("./protocol.mjs").Phase} Phase */
/** @typedef {import("./protocol.mjs").Scenario} Scenario */
/** @typedef {import("./protocol.mjs").Subject} Subject */
/** @typedef {import("./protocol.mjs").TimedResult} TimedResult */
/**
 * @template {Tier} [T=Tier]
 * @typedef {import("./harness.mjs").Session<T>} Session
 */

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
 * What a scenario of `session`'s tier times: its `build`, or its `scan`, which
 * only the library tier's session has (harness.mjs). A scenario names its tier,
 * so one that times `scan` is on that tier; one that is not is a table error.
 *
 * @param {Session} session
 * @param {Scenario["times"]} times
 * @param {string} task
 * @returns {() => unknown}
 */
function timedBy(session, times, task) {
	if (times === "build") return session.build;
	if ("scan" in session && typeof session.scan === "function") {
		return /** @type {() => unknown} */ (session.scan);
	}
	throw new Error(`${task} times a scan, which its tier's session has none of.`);
}

/**
 * A tier's scenarios, each the latency of its task.
 *
 * @param {Context} context
 * @param {Tier} tier
 * @returns {Promise<TimedResult>}
 */
export async function measureTimed(context, tier) {
	const session = await openSession(context.engine, context.dir, tier);
	const bench = timedBench(context);
	try {
		// In the order the scenarios are listed, which is the order tinybench runs
		// them in, each timing its session's `build` or `scan`.
		for (const { task, times, edits } of SCENARIOS.filter((scenario) => scenario.tier === tier)) {
			bench.add(
				task,
				timedBy(session, times, task),
				edits ? { beforeEach: session.edit } : undefined,
			);
		}
		await bench.run();
	} finally {
		await session.close();
	}
	return { ...context.subject, phase: tier, tasks: collectTasks(bench) };
}

async function main() {
	const options = readArgs({
		engine: choice(ENGINE_IDS),
		size: choice(SIZE_IDS),
		phase: choice(/** @type {Phase[]} */ (["cold", ...TIMED_TIERS]), "cold"),
		"warmup-ms": number(250),
		"bench-ms": positive(1000),
	});
	const engine = await loadEngine(options.engine);
	const { dir } = await ensureFixtures(options.size);
	/** @type {Context} */
	const context = {
		engine,
		dir,
		subject: engineSubject(options.engine, options.size),
		warmupMs: options["warmup-ms"],
		benchMs: options["bench-ms"],
	};
	writeResult(
		options.phase === "cold"
			? await measureCold(context)
			: await measureTimed(context, options.phase),
	);
}

if (isMain(import.meta.url)) await main();
