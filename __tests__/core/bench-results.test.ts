/**
 * What the bench makes of what it measured: the cold sample a run keeps
 * (`bench/src/run.mjs`), the rows it records, each saying what it was measured
 * under, in the files `bench/src/results.mjs` names, the table rendered from
 * them (`bench/src/table.mjs`), and a profile's self times
 * (`bench/src/profile.mjs`).
 */

import type { Profiler } from "node:inspector";
import { describe, expect, it } from "vitest";
import { ENGINES } from "../../bench/src/engines/index.mjs";
import { asJson } from "../../bench/src/format.mjs";
import { selfTimes } from "../../bench/src/profile.mjs";
import type { BenchRow, ColdResult } from "../../bench/src/protocol.mjs";
import { rowTasks, SCENARIOS } from "../../bench/src/protocol.mjs";
import { cliRowsFile, latestRows, rowsFile, tableFile } from "../../bench/src/results.mjs";
import { fastestCold } from "../../bench/src/run.mjs";
import { renderMarkdown, SCENARIO_COLUMNS } from "../../bench/src/table.mjs";

const LATENCY = { meanMs: 12, medianMs: 12, p99Ms: 12, samples: 1, rmeMs: 0 };

/** One cold sample as a measurement reports it: `overrides` over a 1k tree's. */
function coldResult(overrides: Partial<ColdResult> = {}): ColdResult {
	return {
		engine: "unocss",
		label: "UnoCSS",
		version: "1.0.0",
		size: "1k",
		phase: "cold",
		coldMs: 90,
		files: 1000,
		sourceBytes: 2048,
		cssBytes: 1,
		minifiedBytes: 1024,
		covered: 10,
		coverageOf: 10,
		maxRssKb: 2048,
		...overrides,
	};
}

/** A results row, as `run.mjs` folds a cold sample and its tiers' scenarios into one. */
function row(
	engine: BenchRow["engine"],
	size: BenchRow["size"],
	coldMs: number,
	overrides: Partial<BenchRow> = {},
): BenchRow {
	const { phase: _phase, ...cold } = coldResult({ engine, label: engine, size, coldMs });
	return {
		...cold,
		date: "2026-10-30",
		coldRuns: 3,
		env: { node: "22.12.0", platform: "darwin", arch: "arm64", cpu: "M1", cpus: 8 },
		tasks: Object.fromEntries(SCENARIOS.map(({ task }) => [task, LATENCY])) as BenchRow["tasks"],
		...overrides,
	};
}

describe("a run's cold sample", () => {
	it("is the fastest of the runs, without its phase", () => {
		const { phase: _phase, ...fastest } = coldResult({ coldMs: 80, maxRssKb: 3 });
		expect(
			fastestCold([
				coldResult({ coldMs: 90, maxRssKb: 1 }),
				coldResult({ coldMs: 80, maxRssKb: 3 }),
				coldResult({ coldMs: 85, maxRssKb: 2 }),
			]),
		).toEqual(fastest);
	});
});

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

	it("hold exactly every scenario's task", () => {
		const all = Object.fromEntries(SCENARIOS.map(({ task }) => [task, LATENCY]));
		expect(rowTasks(all)).toEqual(all);
		expect(() => rowTasks({ scan: LATENCY })).toThrow("rebuild-watched");
		expect(() => rowTasks({ ...all, extra: LATENCY })).toThrow("extra");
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

	it("names every engine in how the watched column is measured", () => {
		for (const { label, watchedPath } of Object.values(ENGINES)) {
			expect(SCENARIO_COLUMNS["rebuild-watched"].method).toContain(
				`${label} through ${watchedPath}`,
			);
		}
	});
});

describe("a results file", () => {
	it("is named for what it holds: a day's rows, its CLI rows, or its table", () => {
		expect(rowsFile("2026-10-30")).toBe("2026-10-30.jsonl");
		expect(cliRowsFile("2026-10-30")).toBe("2026-10-30.cli.jsonl");
		expect(tableFile("2026-10-30")).toBe("2026-10-30.md");
	});

	it("is plain JSON with a final newline", () => {
		expect(asJson({ sizes: ["1k"], env: {} })).toBe(
			'{\n\t"sizes": [\n\t\t"1k"\n\t],\n\t"env": {}\n}\n',
		);
	});
});

describe("a profile's self times", () => {
	it("count self time per function, per rebuild, slowest first", () => {
		const frame = (id: number, functionName: string, url: string): Profiler.ProfileNode => ({
			id,
			callFrame: { functionName, url, scriptId: String(id), lineNumber: id, columnNumber: 0 },
		});
		const profile: Profiler.Profile = {
			nodes: [
				frame(1, "parse", "file:///repo/node_modules/postcss/parse.js"),
				frame(2, "", "file:///repo/dist/index.mjs"),
				frame(3, "stop", "node:inspector"),
			],
			startTime: 0,
			endTime: 1000,
			samples: [1, 2, 1, 3],
			timeDeltas: [100, 300, 500, 900],
		};
		expect(selfTimes([profile, profile], 2)).toEqual([
			{ name: "parse  node_modules/postcss/parse.js:2", ms: 0.6, samples: 4 },
			{ name: "(anonymous)  dist/index.mjs:3", ms: 0.3, samples: 2 },
		]);
	});
});
