// @ts-check

/**
 * The timed scenarios' runner: where tinybench is configured and its results
 * are read. A scenario that fails fails the child process, and `spawnCollect`
 * then rejects with its stderr, so a failure cannot reach a results row.
 */

import { Bench } from "tinybench";

/** @typedef {import("./protocol.mjs").TaskResult} TaskResult */

/**
 * @param {{ warmupMs: number; benchMs: number }} options
 * @returns {Bench}
 */
export function timedBench({ warmupMs, benchMs }) {
	return new Bench({ warmupTime: warmupMs, time: benchMs, throws: true });
}

/**
 * Each task's latency, by the scenario's task name. Throws for a task that did
 * not complete.
 *
 * @param {Bench} bench
 * @returns {Record<string, TaskResult>}
 */
export function collectTasks(bench) {
	/** @type {Record<string, TaskResult>} */
	const tasks = {};
	for (const { name, result } of bench.tasks) {
		if (result.state !== "completed") {
			throw new Error(`${name} ended ${result.state}, so it has no latency to record`);
		}
		const { latency } = result;
		tasks[name] = {
			meanMs: latency.mean,
			medianMs: latency.p50,
			p99Ms: latency.p99,
			samples: latency.samplesCount,
			rmeMs: latency.rme,
		};
	}
	return tasks;
}
