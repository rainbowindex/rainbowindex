// @ts-check

/**
 * What a run records, in the bench package's `results/`: which files it holds
 * and what each is named, rows appended and read back, and the day's table
 * rendered from them.
 *
 * A timed run's record is its rows, appended to the day's rows file a line
 * each. A row says everything it was measured under, so a partial run adds to
 * the day's rows without relabelling the ones before it, and the sizes and
 * engines a table shows are read off the rows. A day's table is rendered from
 * its rows and nothing else. The CLI tier's rows have a file of their own and
 * no table. `results/` is written by running the bench, not committed.
 */

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform } from "node:os";
import { join } from "node:path";
import { ENGINE_IDS } from "./engines/index.mjs";
import { renderMarkdown } from "./table.mjs";
import { BENCH_ROOT, SIZE_IDS } from "./tree.mjs";

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./protocol.mjs").BenchRow} BenchRow */
/** @typedef {import("./protocol.mjs").Environment} Environment */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

const RESULTS = join(BENCH_ROOT, "results");

/**
 * A day's timed rows, one `BenchRow` a line.
 *
 * @param {string} date `YYYY-MM-DD`
 */
export const rowsFile = (date) => `${date}.jsonl`;

/**
 * A day's CLI-tier rows, one `CliRow` a line.
 *
 * @param {string} date `YYYY-MM-DD`
 */
export const cliRowsFile = (date) => `${date}.cli.jsonl`;

/**
 * A day's table, rendered from its timed rows.
 *
 * @param {string} date `YYYY-MM-DD`
 */
export const tableFile = (date) => `${date}.md`;

/** The Tailwind parity report. */
export const PARITY = "parity.json";

/** Today, `YYYY-MM-DD`: what a run's results files are named by. */
export const today = () => new Date().toISOString().slice(0, 10);

/**
 * The machine this process is running on, as a row records it.
 *
 * @returns {Environment}
 */
export function environment() {
	const cpuList = cpus();
	return {
		node: process.versions.node,
		platform: platform(),
		arch: arch(),
		cpu: cpuList[0]?.model ?? "unknown",
		cpus: cpuList.length,
	};
}

/**
 * Writes files into `results/`, by name.
 *
 * @param {Record<string, string>} files
 * @returns {Promise<string[]>} What was written, as `results/<name>`.
 */
export async function writeResults(files) {
	await mkdir(RESULTS, { recursive: true });
	for (const [name, body] of Object.entries(files)) await writeFile(join(RESULTS, name), body);
	return Object.keys(files).map((name) => `results/${name}`);
}

/**
 * Appends rows to a rows file in `results/`, one line each.
 *
 * @param {string} name `rowsFile(date)` or `cliRowsFile(date)`.
 * @param {readonly unknown[]} rows
 * @returns {Promise<string>} What was written, as `results/<name>`.
 */
export async function appendRows(name, rows) {
	await mkdir(RESULTS, { recursive: true });
	await appendFile(join(RESULTS, name), rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
	return `results/${name}`;
}

/**
 * Every row of a day's timed rows, in the order they were measured.
 *
 * @param {string} date `YYYY-MM-DD`
 * @returns {Promise<BenchRow[]>}
 */
async function readRows(date) {
	const text = await readFile(join(RESULTS, rowsFile(date)), "utf8");
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line));
}

/**
 * The last row measured for each (size, engine) pair, smallest size first and
 * engines in table order, so a table reads the same whichever order a day's
 * runs came in.
 *
 * @template {{ size: SizeId; engine: EngineId }} R
 * @param {readonly R[]} rows
 * @returns {R[]}
 */
export function latestRows(rows) {
	const latest = new Map(rows.map((row) => [`${row.size}\u0000${row.engine}`, row]));
	return [...latest.values()].sort(
		(a, b) =>
			SIZE_IDS.indexOf(a.size) - SIZE_IDS.indexOf(b.size) ||
			ENGINE_IDS.indexOf(a.engine) - ENGINE_IDS.indexOf(b.engine),
	);
}

/**
 * The table a day's rows render to: the last row of each (size, engine) pair.
 *
 * @param {string} date `YYYY-MM-DD`
 * @returns {Promise<string>}
 */
export async function dayTable(date) {
	return renderMarkdown(latestRows(await readRows(date)));
}
