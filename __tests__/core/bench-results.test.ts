/**
 * The results the bench records: rows that each say what they were measured
 * under, in the files `bench/src/results.mjs` names, and the table rendered from
 * them (`bench/src/table.mjs`).
 */

import { describe, expect, it } from "vitest";
import type { BenchRow } from "../../bench/src/protocol.mjs";
import { phaseTasks, rowTasks, SCENARIOS, TIMED_PHASES } from "../../bench/src/protocol.mjs";
import { staleTables } from "../../bench/src/record.mjs";
import {
	asJson,
	cliRowsFile,
	isTable,
	LATEST,
	latestRows,
	renderedTables,
	rowDays,
	rowsFile,
	tableFile,
} from "../../bench/src/results.mjs";
import { renderMarkdown } from "../../bench/src/table.mjs";

const LATENCY = { meanMs: 12, medianMs: 12, p99Ms: 12, samples: 1, rmeMs: 0 };

/** A results row, as `run.mjs` folds a cold sample and its timed phases into one. */
function row(
	engine: BenchRow["engine"],
	size: BenchRow["size"],
	coldMs: number,
	overrides: Partial<BenchRow> = {},
): BenchRow {
	return {
		date: "2026-10-30",
		coldRuns: 3,
		env: { node: "22.12.0", platform: "darwin", arch: "arm64", cpu: "M1", cpus: 8 },
		engine,
		label: engine,
		version: "1.0.0",
		size,
		coldMs,
		files: 1000,
		sourceBytes: 2048,
		cssBytes: 1,
		minifiedBytes: 1024,
		covered: 10,
		coverageOf: 10,
		maxRssKb: 2048,
		tasks: Object.fromEntries(SCENARIOS.map(({ task }) => [task, LATENCY])) as BenchRow["tasks"],
		...overrides,
	};
}

describe("the bench's rows", () => {
	it("keep the last measurement of each pair, smallest size first and engines in table order", () => {
		const rows = latestRows([
			row("tailwind", "10k", 900),
			row("rainbowindex", "10k", 800),
			row("unocss", "1k", 95),
			row("rainbowindex", "1k", 90),
			row("rainbowindex", "10k", 700),
		]);
		expect(rows.map(({ engine, size, coldMs }) => `${size} ${engine} ${coldMs}`)).toEqual([
			"1k rainbowindex 90",
			"1k unocss 95",
			"10k rainbowindex 700",
			"10k tailwind 900",
		]);
	});

	it("are not relabelled by a later partial run with other settings", () => {
		const markdown = renderMarkdown(
			latestRows([
				row("rainbowindex", "1k", 90, { coldRuns: 3 }),
				row("tailwind", "1k", 95, {
					coldRuns: 1,
					version: "4.3.3",
					env: { node: "24.0.0", platform: "linux", arch: "x64", cpu: "Xeon", cpus: 4 },
				}),
			]),
		);
		expect(markdown).toContain("the fastest of 1 or 3 runs");
		expect(markdown).toContain("darwin/arm64, Node 22.12.0, 8× M1");
		expect(markdown).toContain("linux/x64, Node 24.0.0, 4× Xeon");
		expect(markdown).toContain("- **rainbowindex** `1.0.0`");
		expect(markdown).toContain("- **tailwind** `4.3.3`");
	});

	it("say everything a table shows: its date, its sizes and its engines", () => {
		const markdown = renderMarkdown(latestRows([row("unocss", "10k", 900)]));
		expect(markdown).toContain("# Benchmark results — 2026-10-30");
		expect(markdown).toContain("`pnpm bench --sizes=10k`");
		expect(markdown).toContain("## 10k — 1,000 files, 2 KB of source");
		expect(markdown).not.toContain("## 1k");
		expect(markdown).not.toContain("**rainbowindex**");
	});

	it("name what an engine does not cover", () => {
		const markdown = renderMarkdown([row("tailwind", "1k", 90, { covered: 7 })]);
		expect(markdown).toContain("Of the 10 distinct classes in this tree, tailwind is missing 3.");
		expect(markdown).toContain("70.0%");
	});

	it("hold every scenario's task, each measured by its own phase", () => {
		const all = Object.fromEntries(SCENARIOS.map(({ task }) => [task, LATENCY]));
		for (const phase of TIMED_PHASES) {
			const own = SCENARIOS.filter((scenario) => scenario.phase === phase);
			expect(() =>
				phaseTasks(phase, Object.fromEntries(own.map(({ task }) => [task, LATENCY]))),
			).not.toThrow();
			expect(() => phaseTasks(phase, all), phase).toThrow(`the ${phase} phase ran`);
		}
		expect(rowTasks(all)).toEqual(all);
		expect(() => rowTasks({ scan: LATENCY })).toThrow("rebuild-watched");
	});

	it("fail to render a task they lack, rather than showing an empty cell", () => {
		const tasks = { scan: LATENCY } as unknown as BenchRow["tasks"];
		expect(() => renderMarkdown([row("tailwind", "1k", 90, { tasks })])).toThrow(TypeError);
	});
});

describe("the bench's table", () => {
	it("describes every column it shows", () => {
		const markdown = renderMarkdown([row("tailwind", "1k", 90)]);
		const header = markdown.split("\n").find((line) => line.startsWith("| Engine"));
		const columns = (header ?? "")
			.split("|")
			.map((cell) => cell.trim())
			.filter((cell) => cell !== "" && cell !== "Engine");
		expect(columns).toContain("Coverage");
		for (const column of columns) expect(markdown).toContain(`- **${column}** `);
	});
});

describe("a results file", () => {
	it("is named for what it holds: a day's rows, its CLI rows, its table, or the newest table", () => {
		expect(rowsFile("2026-10-30")).toBe("2026-10-30.jsonl");
		expect(cliRowsFile("2026-10-30")).toBe("2026-10-30.cli.jsonl");
		expect(tableFile("2026-10-30")).toBe("2026-10-30.md");
		expect(isTable(LATEST)).toBe(true);
		expect(isTable(tableFile("2026-10-30"))).toBe(true);
		// Prose that cites a table, and rows, are not tables.
		expect(isTable("2026-09-07.scanner-decision.md")).toBe(false);
		expect(isTable(rowsFile("2026-10-30"))).toBe(false);
	});

	it("is plain JSON with a final newline", () => {
		expect(asJson({ sizes: ["1k"], env: {} })).toBe(
			'{\n\t"sizes": [\n\t\t"1k"\n\t],\n\t"env": {}\n}\n',
		);
	});
});

describe("the committed record", () => {
	it("renders a table for each day with rows, and the newest again as latest.md", async () => {
		const days = await rowDays();
		const tables = await renderedTables();
		// A checkout with no recorded run has no rows, and so no tables at all.
		const latest = days.length > 0 ? [LATEST] : [];
		expect(Object.keys(tables).sort()).toEqual([...days.map(tableFile), ...latest].sort());
		if (days.length > 0) expect(tables[LATEST]).toBe(tables[tableFile(days.at(-1) ?? "")]);
	});

	it("holds only tables its rows render to", async () => {
		// A table edited by hand, or left behind when its rows changed, reads as
		// a measurement nobody made (`pnpm --filter @rainbowindex/bench bench:record`).
		expect(await staleTables()).toEqual([]);
	});
});
