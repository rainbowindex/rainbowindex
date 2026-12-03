// @ts-check

/**
 * The committed record, held to the code that writes it.
 *
 * Every table in `results/` is what `results.mjs` renders from the rows beside
 * it: a day's table from that day's rows, and `latest.md` from the newest day's.
 * Checking that keeps the record from drifting from the renderer, and keeps a
 * table from showing numbers that no rows hold. The other files there are rows
 * with no table (the CLI tier's), the parity report, prose that cites a table (a
 * decision record), and `archive/`, which holds the documents from before this
 * format as they were recorded and which nothing reads.
 *
 *   node src/record.mjs           # exit 1 naming each table its rows do not render to
 *   node src/record.mjs --write   # render them again, after a change to the renderer
 */

import { isMain } from "../../scripts/lib/repo.mjs";
import { readOptions } from "./cli.mjs";
import {
	isTable,
	readResultFile,
	renderedTables,
	resultFiles,
	rowDays,
	writeDayTable,
} from "./results.mjs";

/**
 * The tables in `results/` that are not what their rows render to, each with
 * why: a day's table or `latest.md` that differs from its rendering, is missing,
 * or has no rows to have been rendered from.
 *
 * @returns {Promise<string[]>} Empty when the record is whole.
 */
export async function staleTables() {
	const rendered = await renderedTables();
	const stale = [];
	for (const [name, text] of Object.entries(rendered)) {
		const committed = await readResultFile(name);
		if (committed === null) stale.push(`${name}: missing`);
		else if (committed !== text) stale.push(`${name}: not what its rows render to`);
	}
	for (const name of await resultFiles()) {
		if (isTable(name) && !(name in rendered)) stale.push(`${name}: no rows to render it from`);
	}
	return stale;
}

async function main() {
	const { values } = readOptions({ write: { type: "boolean", default: false } });
	if (values.write) {
		const written = [];
		for (const date of await rowDays()) written.push(...(await writeDayTable(date)).written);
		console.log(`written: ${written.join(", ")}`);
		return;
	}
	const stale = await staleTables();
	for (const line of stale) console.error(line);
	if (stale.length > 0) {
		console.error("render them again with `node src/record.mjs --write`");
		process.exitCode = 1;
	} else {
		console.log("every table in results/ is what its rows render to");
	}
}

if (isMain(import.meta.url)) await main();
