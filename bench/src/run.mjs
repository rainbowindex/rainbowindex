// @ts-check

/**
 * Benchmark orchestrator.
 *
 * Spawns `measure.mjs` once per (engine, size, phase) so no engine is timed in
 * a process another has already warmed, collects the record each run emits,
 * appends a row per pair to the day's rows and writes the day's table from
 * them.
 *
 *   pnpm bench                          # 1k and 10k, all three engines
 *   pnpm bench --sizes=1k,10k,50k       # add the large tree
 *   pnpm bench --engines=rainbowindex   # one engine, for a before/after
 *   pnpm bench --cold-runs=5 --bench-ms=3000
 */

import { fileURLToPath } from "node:url";
import { isMain } from "../../scripts/lib/repo.mjs";
import { engines, positive, readArgs, sizes, spawnCollect } from "./cli.mjs";
import { prepareSizes } from "./fixtures.mjs";
import { ms } from "./format.mjs";
import { readResult, rowTasks, TIMED_TIERS } from "./protocol.mjs";
import {
	appendRows,
	dayTable,
	environment,
	rowsFile,
	tableFile,
	today,
	writeResults,
} from "./results.mjs";
import { BENCH_ROOT } from "./tree.mjs";

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./protocol.mjs").BenchRow} BenchRow */
/** @typedef {import("./protocol.mjs").ColdResult} ColdResult */
/** @typedef {import("./protocol.mjs").MeasureResult} MeasureResult */
/** @typedef {import("./protocol.mjs").Phase} Phase */
/** @typedef {import("./protocol.mjs").TaskResult} TaskResult */
/** @typedef {import("./protocol.mjs").Tasks} Tasks */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

const MEASURE = fileURLToPath(new URL("./measure.mjs", import.meta.url));

/**
 * The cold sample a row keeps: the fastest. A cold start has a floor and no
 * ceiling, so the minimum is the sample least polluted by whatever else the
 * machine was doing. Peak RSS is taken from the same run for consistency.
 *
 * @param {readonly ColdResult[]} samples At least one.
 * @returns {Omit<ColdResult, "phase">}
 */
export function fastestCold(samples) {
	const { phase: _phase, ...best } = samples.reduce((fastest, sample) =>
		sample.coldMs < fastest.coldMs ? sample : fastest,
	);
	return best;
}

/**
 * Runs one measurement child and returns the record it emitted, which has to be
 * of the phase it was asked for.
 *
 * @template {Phase} P
 * @param {{ engine: EngineId; size: SizeId; phase: P }} measurement
 * @param {number} benchMs How long a tier's measurement runs each task for.
 * @returns {Promise<MeasureResult & { phase: P }>}
 */
async function spawnMeasure({ engine, size, phase }, benchMs) {
	const args = [`--engine=${engine}`, `--size=${size}`, `--phase=${phase}`];
	if (phase !== "cold") args.push(`--bench-ms=${benchMs}`);
	const { stdout, stderr } = await spawnCollect(process.execPath, [MEASURE, ...args], {
		cwd: BENCH_ROOT,
	});
	const result = readResult(stdout);
	if (result?.phase !== phase) {
		throw new Error(`measure ${args.join(" ")} printed no ${phase} result\n${stdout}${stderr}`);
	}
	// The check above is what makes it the phase's record.
	return /** @type {MeasureResult & { phase: P }} */ (result);
}

/** @param {Partial<Tasks>} tasks */
function printTasks(tasks) {
	for (const [name, task] of Object.entries(tasks)) {
		process.stdout.write(` ${name}=${ms(task.medianMs)}`);
	}
}

async function main() {
	const options = readArgs({
		sizes: sizes(),
		engines: engines(),
		"cold-runs": positive(3),
		"bench-ms": positive(1500),
	});
	const coldRuns = options["cold-runs"];
	const benchMs = options["bench-ms"];
	await prepareSizes(options.sizes);

	const date = today();
	const env = environment();
	/** @type {BenchRow[]} */
	const rows = [];

	for (const size of options.sizes) {
		for (const engine of options.engines) {
			process.stdout.write(`  ${size} ${engine} cold`);
			/** @type {ColdResult[]} */
			const samples = [];
			for (let run = 0; run < coldRuns; run++) {
				const sample = await spawnMeasure({ engine, size, phase: "cold" }, benchMs);
				process.stdout.write(` ${ms(sample.coldMs)}`);
				samples.push(sample);
			}

			// One child per tier, in the order the scenarios name them, and the row
			// holds exactly every scenario's task (`rowTasks`).
			/** @type {Record<string, TaskResult>} */
			const tasks = {};
			for (const tier of TIMED_TIERS) {
				process.stdout.write(` | ${tier}`);
				const measured = await spawnMeasure({ engine, size, phase: tier }, benchMs);
				printTasks(measured.tasks);
				Object.assign(tasks, measured.tasks);
			}
			process.stdout.write("\n");

			rows.push({ date, coldRuns, env, ...fastestCold(samples), tasks: rowTasks(tasks) });
		}
	}

	// Rows are the record: a partial run adds to the day's, and the table shows the
	// last row of each (size, engine) pair.
	const appended = await appendRows(rowsFile(date), rows);
	const table = await dayTable(date);
	const written = await writeResults({ [tableFile(date)]: table });

	console.log("");
	console.log(table);
	console.log(`written: ${[appended, ...written].join(", ")}`);
}

if (isMain(import.meta.url)) await main();
