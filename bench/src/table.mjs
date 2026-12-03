// @ts-check

/**
 * Markdown rendering for a set of results rows, and the formats its durations
 * and sizes are written in, which the console reporters print too.
 *
 * One table per size, engines as rows, scenarios as columns — the shape that
 * answers "which is faster on my codebase" without the reader having to hold
 * three numbers in their head.
 */

import { ENGINE_IDS, ENGINES } from "./engines/index.mjs";
import { SCENARIOS } from "./protocol.mjs";

/** @typedef {import("./protocol.mjs").BenchRow} BenchRow */
/** @typedef {import("./protocol.mjs").TaskName} TaskName */

/**
 * A duration, in milliseconds, as the bench writes one.
 *
 * @param {number} value
 */
export function ms(value) {
	if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
	if (value >= 10) return `${value.toFixed(0)} ms`;
	return `${value.toFixed(2)} ms`;
}

/**
 * A size, in bytes, as the bench writes one: in KB, or in MB from a megabyte up.
 *
 * @param {number} bytes
 */
export function kb(bytes) {
	if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
	return `${(bytes / 1024).toFixed(0)} KB`;
}

/** @param {number} kbytes */
function mb(kbytes) {
	return `${(kbytes / 1024).toFixed(0)} MB`;
}

/**
 * The distinct values, in the order they first appear.
 *
 * @template T
 * @param {readonly T[]} values
 * @returns {T[]}
 */
const distinct = (values) => [...new Set(values)];

/**
 * Right-pad every cell so the raw markdown is readable in a diff.
 *
 * @param {readonly string[]} header
 * @param {readonly string[][]} rows
 */
function renderTable(header, rows) {
	const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
	/** @param {readonly string[]} cells */
	const line = (cells) => `| ${cells.map((c, i) => String(c).padEnd(widths[i])).join(" | ")} |`;
	return [
		line(header),
		`| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`,
		...rows.map(line),
	].join("\n");
}

/**
 * A measured column: its header, its cell for a row, and how it is measured —
 * the Method section's bullet, after the column's name.
 *
 * @typedef {object} Measure
 * @property {string} column
 * @property {(row: BenchRow) => string} cell
 * @property {(rows: readonly BenchRow[]) => string} method
 */

/** How each engine's watched tier reaches its watch path, from the registry. */
const WATCHED_PATHS = Object.values(ENGINES)
	.map(({ label, watchedPath }) => `${label} through ${watchedPath}`)
	.join("; ");

/**
 * Each timed scenario's column and how it is measured, by its task: the header
 * its median fills, and the Method section's text after the column's name. A
 * scenario `protocol.mjs` defines without an entry here is a type error.
 *
 * @type {Readonly<Record<TaskName, { column: string; method: string }>>}
 */
export const SCENARIO_COLUMNS = Object.freeze({
	"rebuild-watched": {
		column: "Rebuild (watched)",
		method:
			"is the column to read if you want to know what saving a file costs. Each engine runs " +
			`the path its own watch mode runs, over the tree on disk, and is told which file changed: ${WATCHED_PATHS}.`,
	},
	"rebuild-unchanged": {
		column: "Rebuild (unchanged)",
		method:
			"is the in-memory library tier: medians from " +
			"[tinybench](https://github.com/tinylibs/tinybench) against a warm engine handed the " +
			"whole file list again. That is a fair comparison of the engines' full-rebuild cost " +
			"and an unfair model of a dev server, which re-reads only what changed.",
	},
	"rebuild-incremental": {
		column: "Rebuild (1 file)",
		method:
			"is the same tier with one file's classes changed on every iteration, so no " +
			"iteration but the first can be served from a candidate cache.",
	},
	scan: {
		column: "Scan only",
		method: "is each engine's own public extraction path with no CSS generated.",
	},
});

/**
 * Every measured column, in the order the table shows them: the cold build,
 * each timed scenario in the order `protocol.mjs` lists them, the output, the
 * memory and the coverage. The table's header and cells and its Method section
 * are all read off this list, so a column cannot be shown without being
 * described.
 *
 * @type {readonly Measure[]}
 */
const MEASURES = [
	{
		column: "Cold build",
		cell: (r) => ms(r.coldMs),
		method: (rows) => {
			const runs = distinct(rows.map((r) => r.coldRuns)).sort((a, b) => a - b);
			return (
				"is a fresh process each sample: read the tree off disk, construct the engine, produce " +
				`the stylesheet. The figure is the fastest of ${runs.join(" or ")} runs, because noise ` +
				"on a cold start only ever adds."
			);
		},
	},
	...SCENARIOS.map(
		/** @returns {Measure} */
		({ task }) => ({
			column: SCENARIO_COLUMNS[task].column,
			cell: (r) => ms(r.tasks[task].medianMs),
			method: () => SCENARIO_COLUMNS[task].method,
		}),
	),
	{
		column: "Output",
		cell: (r) => kb(r.minifiedBytes),
		method: () =>
			"is minified by the same LightningCSS pass for every engine, targeting one modern " +
			"browser baseline, so the byte counts are comparable.",
	},
	{
		column: "Peak RSS",
		cell: (r) => mb(r.maxRssKb),
		method: () => "is `process.resourceUsage().maxRSS` for the cold-build process.",
	},
	{
		column: "Coverage",
		cell: (r) => `${((100 * r.covered) / r.coverageOf).toFixed(1)}%`,
		method: () =>
			"is the share of the distinct classes in the fixture tree that the engine emitted a rule " +
			"for. Below 100% means the engine does not implement some of them.",
	},
];

/**
 * @param {readonly BenchRow[]} rows What to show, as `latestRows` returns them.
 */
export function renderMarkdown(rows) {
	const sizes = distinct(rows.map((r) => r.size));
	const machines = distinct(
		rows.map(({ env }) => `${env.platform}/${env.arch}, Node ${env.node}, ${env.cpus}× ${env.cpu}`),
	);
	const out = [];
	out.push(`# Benchmark results — ${rows[0].date}`);
	out.push("");
	out.push(
		`Generated by [\`bench/\`](../README.md) on ${machines.join("; ")}. ` +
			`Reproduce with \`pnpm bench --sizes=${sizes.join(",")}\`.`,
	);
	out.push("");
	out.push("Engines under test:");
	out.push("");
	for (const id of ENGINE_IDS) {
		const measured = rows.filter((r) => r.engine === id);
		for (const line of distinct(measured.map((r) => `- **${r.label}** \`${r.version}\``))) {
			out.push(line);
		}
	}
	out.push("");

	for (const size of sizes) {
		const inSize = rows.filter((r) => r.size === size);
		const { files, sourceBytes, coverageOf } = inSize[0];
		out.push(`## ${size} — ${files.toLocaleString("en-US")} files, ${kb(sourceBytes)} of source`);
		out.push("");
		out.push(
			renderTable(
				["Engine", ...MEASURES.map((measure) => measure.column)],
				inSize.map((r) => [r.label, ...MEASURES.map((measure) => measure.cell(r))]),
			),
		);
		out.push("");
		const missing = inSize.filter((r) => r.covered < r.coverageOf);
		if (missing.length > 0) {
			out.push(
				`Of the ${coverageOf.toLocaleString("en-US")} distinct classes in this tree, ` +
					missing.map((r) => `${r.label} is missing ${r.coverageOf - r.covered}`).join(", ") +
					".",
			);
			out.push("");
		}
	}

	out.push("## Method");
	out.push("");
	for (const measure of MEASURES) out.push(`- **${measure.column}** ${measure.method(rows)}`);
	out.push("");
	return `${out.join("\n")}\n`;
}
