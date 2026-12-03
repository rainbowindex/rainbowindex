// @ts-check

/**
 * The results the bench records: which files `results/` holds and what each is
 * named, and reading and writing them, the tables included.
 *
 * A timed run's record is its rows, appended to the day's rows file a line
 * each. A row says everything it was measured under, so a partial run adds to
 * the day's rows without relabelling the ones before it, and the sizes and
 * engines a table shows are read off the rows. A day's table is rendered from
 * its rows and nothing else, and `latest.md` is the newest day's table;
 * `record.mjs` holds the committed tables to that. The CLI tier's rows have a
 * file of their own and no table. The documents from before this format are in
 * `results/archive/`, as they were recorded; nothing reads them.
 */

import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform } from "node:os";
import { join } from "node:path";
import { ENGINE_IDS } from "./engines/index.mjs";
import { renderMarkdown } from "./table.mjs";
import { BENCH_ROOT, SIZE_IDS } from "./tree.mjs";

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./protocol.mjs").BenchRow} BenchRow */
/** @typedef {import("./protocol.mjs").Environment} Environment */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

/** Where every run writes what it measured: the bench package's `results/`. */
const RESULTS = join(BENCH_ROOT, "results");

// ---------------------------------------------------------------------------
// What `results/` holds
// ---------------------------------------------------------------------------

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

/** The newest day's table, under a name that does not change. */
export const LATEST = "latest.md";

/** The Tailwind parity report, which `parity.mjs --json` writes. */
export const PARITY = "parity.json";

/** A date as a day's files are named by it. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The day whose `kind` file `name` is.
 *
 * @param {string} name A file in `results/`.
 * @param {(date: string) => string} kind `rowsFile`, `cliRowsFile` or `tableFile`.
 * @returns {string | null} Null when it is no day's `kind` file.
 */
function dayOf(name, kind) {
	const date = name.slice(0, "YYYY-MM-DD".length);
	return DATE.test(date) && kind(date) === name ? date : null;
}

/**
 * Whether a file in `results/` is a table: a day's, or `latest.md`.
 *
 * @param {string} name
 */
export const isTable = (name) => name === LATEST || dayOf(name, tableFile) !== null;

// ---------------------------------------------------------------------------
// Reading and writing it
// ---------------------------------------------------------------------------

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
 * `value` as the JSON the bench writes to disk, one spelling for every file, a
 * results document and a tree's manifest alike: tab-indented, with a final
 * newline.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function asJson(value) {
	return `${JSON.stringify(value, null, "\t")}\n`;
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
 * The files directly in `results/`, by name and sorted: `archive/` is not among
 * them. None before the first run is recorded, when `results/` does not exist:
 * `writeResults` makes it.
 *
 * @returns {Promise<string[]>}
 */
export async function resultFiles() {
	const entries = await readdir(RESULTS, { withFileTypes: true }).catch((error) => {
		if (error?.code === "ENOENT") return [];
		throw error;
	});
	return entries
		.filter((entry) => entry.isFile())
		.map((entry) => entry.name)
		.sort();
}

/**
 * A file in `results/`, by name.
 *
 * @param {string} name
 * @returns {Promise<string | null>} Null when there is none.
 */
export async function readResultFile(name) {
	return readFile(join(RESULTS, name), "utf8").catch((error) =>
		error?.code === "ENOENT" ? null : Promise.reject(error),
	);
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

// ---------------------------------------------------------------------------
// The tables
// ---------------------------------------------------------------------------

/**
 * Every day that has timed rows, oldest first.
 *
 * @returns {Promise<string[]>}
 */
export async function rowDays() {
	return (await resultFiles()).flatMap((name) => dayOf(name, rowsFile) ?? []);
}

/**
 * The tables a day's rows render to, by file name: the day's own, from the last
 * row of each (size, engine) pair, and `latest.md` when the day is the newest
 * of `days`.
 *
 * @param {string} date `YYYY-MM-DD`
 * @param {readonly string[]} days Every day that has rows, oldest first.
 * @returns {Promise<Record<string, string>>}
 */
async function dayTables(date, days) {
	const table = renderMarkdown(latestRows(await readRows(date)));
	return days.at(-1) === date
		? { [tableFile(date)]: table, [LATEST]: table }
		: { [tableFile(date)]: table };
}

/**
 * Every table the rows in `results/` render to, by file name: one per day that
 * has rows, and `latest.md`, the newest of them.
 *
 * @returns {Promise<Record<string, string>>}
 */
export async function renderedTables() {
	const days = await rowDays();
	/** @type {Record<string, string>} */
	const tables = {};
	for (const date of days) Object.assign(tables, await dayTables(date, days));
	return tables;
}

/**
 * Renders a day's rows and writes the tables they render to: the day's own, and
 * `latest.md` when the day is the newest that has rows.
 *
 * @param {string} date `YYYY-MM-DD`
 * @returns {Promise<{ table: string; written: string[] }>} The day's table, and
 *   what was written, as `results/<name>`.
 */
export async function writeDayTable(date) {
	const tables = await dayTables(date, await rowDays());
	return { table: tables[tableFile(date)], written: await writeResults(tables) };
}
