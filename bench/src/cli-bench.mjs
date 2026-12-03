// @ts-check

/**
 * CLI-level benchmark: the shipped command-line tools, end to end.
 *
 * This is a different measurement from `run.mjs`, not a duplicate of it. The
 * library tier hands every engine the same in-memory file list, which skips the
 * part each engine does for itself in real use: expanding a glob and reading the
 * tree. Here they each do their own, from `argv` to a written stylesheet.
 *
 * Uses [hyperfine](https://github.com/sharkdp/hyperfine) when it is on PATH —
 * it warms the filesystem cache, discards outliers and reports a proper
 * confidence interval. It runs each command with no shell in between, so
 * nothing in an argument is expanded. Without it the harness spawns the same
 * commands itself and reports the minimum, which is coarser; each row says which
 * was used so no one compares numbers across the two. Rows are appended to the
 * day's CLI rows (`results.mjs`), each saying what it was measured under.
 *
 *   pnpm bench:cli                          # 1k and 10k, all three engines
 *   pnpm bench:cli --sizes=1k
 *   pnpm bench:cli --engines=rainbowindex   # one engine, for a before/after
 *   pnpm bench:cli --no-hyperfine
 */

import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { isMain } from "../../scripts/lib/repo.mjs";
import { enginesOption, positiveOption, readOptions, sizesOption, spawnCollect } from "./cli.mjs";
import { ENGINES, engineVersion } from "./engines/index.mjs";
import { ensureFixtures } from "./fixtures.mjs";
import { appendRows, cliRowsFile, environment, today } from "./results.mjs";
import { kb, ms } from "./table.mjs";
import { BENCH_ROOT, SOURCE_GLOB } from "./tree.mjs";

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./protocol.mjs").CliRow} CliRow */
/** @typedef {{ id: EngineId; label: string; bin: string; args: string[]; out: string }} Command */

const OUT_DIR = ".bench-out";
/** pnpm links every workspace binary here, the workspace package included. */
const BIN_DIR = join(BENCH_ROOT, "node_modules/.bin");

/**
 * One command per engine, each writing `<OUT_DIR>/<engine>.css` inside the tree
 * (`ENGINES` says why there).
 *
 * @param {string} dir
 * @param {readonly EngineId[]} engines
 * @returns {Command[]}
 */
export function commands(dir, engines) {
	return engines.map((id) => {
		const { label, config, cli } = ENGINES[id];
		const out = `${OUT_DIR}/${id}.css`;
		return {
			id,
			label,
			bin: join(BIN_DIR, cli.bin),
			args: cli.args(SOURCE_GLOB, config.name, out),
			out: join(dir, out),
		};
	});
}

/** Whether hyperfine runs: absent from PATH, the spawn rejects. */
async function hasHyperfine() {
	return spawnCollect("hyperfine", ["--version"], { cwd: BENCH_ROOT, stdout: false }).then(
		() => true,
		() => false,
	);
}

/**
 * One word of a command line as hyperfine splits it with `--shell=none`: single
 * quotes take everything literally, so a `$`, a backtick or a glob reaches the
 * command as written. No shell runs at all, so nothing would expand them anyway;
 * the quoting is only to keep a word with a space in it whole.
 *
 * @param {string} word
 */
export function quoteWord(word) {
	return `'${word.replaceAll("'", "'\\''")}'`;
}

/**
 * One run of a command, timed from spawn to exit.
 *
 * @param {Command} command
 * @param {string} cwd
 */
async function runOnce(command, cwd) {
	return (await spawnCollect(command.bin, command.args, { cwd, stdout: false })).ms;
}

/**
 * The mean of `runs` runs, as hyperfine reports it.
 *
 * @param {Command} command
 * @param {string} cwd
 * @param {number} runs
 */
async function hyperfineMean(command, cwd, runs) {
	const line = [command.bin, ...command.args].map(quoteWord).join(" ");
	const jsonPath = join(cwd, OUT_DIR, `${command.id}.hyperfine.json`);
	// A non-zero exit rejects with hyperfine's stderr; on success its warnings are
	// still shown.
	const { stderr } = await spawnCollect(
		"hyperfine",
		["--shell=none", "--warmup", "1", "--runs", String(runs), "--export-json", jsonPath, line],
		{ cwd, stdout: false },
	);
	if (stderr !== "") process.stderr.write(stderr);
	const report = JSON.parse(await readFile(jsonPath, "utf8"));
	await rm(jsonPath, { force: true });
	return report.results[0].mean * 1000;
}

/**
 * The fastest of `runs` spawns.
 *
 * @param {Command} command
 * @param {string} cwd
 * @param {number} runs
 */
async function spawnMin(command, cwd, runs) {
	let best = Number.POSITIVE_INFINITY;
	for (let i = 0; i < runs; i++) best = Math.min(best, await runOnce(command, cwd));
	return best;
}

async function main() {
	const { values } = readOptions({
		sizes: { type: "string" },
		engines: { type: "string" },
		runs: { type: "string", default: "5" },
		hyperfine: { type: "boolean", default: true },
	});
	const sizes = sizesOption(values.sizes);
	const engines = enginesOption(values.engines);
	const runs = positiveOption(values.runs, "runs");

	const [method, time] =
		values.hyperfine && (await hasHyperfine())
			? /** @type {const} */ (["hyperfine-mean", hyperfineMean])
			: /** @type {const} */ (["spawn-min", spawnMin]);
	console.log(`timing with ${method} of ${runs}`);

	const date = today();
	const env = environment();
	/** @type {CliRow[]} */
	const rows = [];

	for (const size of sizes) {
		const { dir } = await ensureFixtures(size);
		await mkdir(join(dir, OUT_DIR), { recursive: true });
		for (const command of commands(dir, engines)) {
			// One unmeasured run: it proves the command works and warms the page
			// cache, so the first timed sample is not the only one paying for I/O.
			await runOnce(command, dir);
			const outputBytes = (await stat(command.out)).size;
			const elapsed = await time(command, dir, runs);

			console.log(`  ${size} ${command.label.padEnd(14)} ${ms(elapsed)}  ${kb(outputBytes)}`);
			rows.push({
				date,
				size,
				engine: command.id,
				label: command.label,
				version: engineVersion(command.id),
				ms: elapsed,
				method,
				runs,
				outputBytes,
				env,
			});
		}
		await rm(join(dir, OUT_DIR), { recursive: true, force: true });
	}

	console.log(`written: ${await appendRows(cliRowsFile(date), rows)}`);
}

if (isMain(import.meta.url)) await main();
