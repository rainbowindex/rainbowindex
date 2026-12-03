/**
 * The benchmark harness's own honesty: a scenario that fails stops the run, a
 * session is proven fresh on either tier before anything is timed and puts the
 * tree back when it closes, a run reads the tree the generator defines rather
 * than whatever a killed run left behind, and an option that would measure
 * nothing is refused. Its entry points are modules like any other: importing
 * one runs nothing, and what it computes can be called.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Profiler } from "node:inspector";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { commands } from "../../bench/src/cli-bench.mjs";
import {
	enginesOption,
	listOption,
	positiveOption,
	readOptions,
	sizesOption,
} from "../../bench/src/cli.mjs";
import { ENGINE_IDS, ENGINES } from "../../bench/src/engines/index.mjs";
import { createWatchedEngine } from "../../bench/src/engines/unocss.mjs";
import { prepareTree } from "../../bench/src/fixtures.mjs";
import { loadEngine, openSession } from "../../bench/src/harness.mjs";
import { editStream } from "../../bench/src/mutate.mjs";
import { selfTimes } from "../../bench/src/profile.mjs";
import type { ColdResult } from "../../bench/src/protocol.mjs";
import { fastestCold } from "../../bench/src/run.mjs";
import { SCENARIO_COLUMNS } from "../../bench/src/table.mjs";
import { consoleFromHere } from "../helpers/console.js";
import { freshImport } from "../helpers/modules.js";
import { collectTasks, timedBench } from "../../bench/src/tasks.mjs";
import {
	DEFAULT_SIZES,
	EDIT_TARGET,
	fixtureClasses,
	loadSources,
	SIZE_IDS,
	SOURCE_GLOB,
} from "../../bench/src/tree.mjs";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { testProject } from "../helpers/test-project.js";

/** A tree small enough for a unit test. */
const COUNT = 8;

describe("a timed scenario", () => {
	it("that throws fails the run, rather than leaving a gap in the results", async () => {
		const bench = timedBench({ warmupMs: 0, benchMs: 1 });
		bench.add("rebuild-watched", () => {
			throw new Error("the rebuild broke");
		});
		await expect(bench.run()).rejects.toThrow("the rebuild broke");
	});

	it("that was never run cannot be collected as if it had nothing to report", () => {
		const bench = timedBench({ warmupMs: 0, benchMs: 1 });
		bench.add("rebuild-watched", () => {});
		expect(() => collectTasks(bench)).toThrow("rebuild-watched");
	});

	it("that completed reports its latency under its task name", async () => {
		const bench = timedBench({ warmupMs: 0, benchMs: 1 });
		bench.add("rebuild-watched", () => {});
		await bench.run();
		const { "rebuild-watched": latency } = collectTasks(bench);
		expect(latency?.samples).toBeGreaterThan(0);
		expect(latency?.medianMs).toBeGreaterThanOrEqual(0);
	});

	it("names every engine in how the watched column is measured", () => {
		for (const { label, watchedPath } of Object.values(ENGINES)) {
			expect(SCENARIO_COLUMNS["rebuild-watched"].method).toContain(
				`${label} through ${watchedPath}`,
			);
		}
	});
});

describe("a fixture tree", () => {
	it("holds as many files as its size says, the edit target among them", async () => {
		const dir = join(testProject(), "tree");
		expect(await prepareTree(dir, COUNT)).toBe(true);
		const sources = await loadSources(dir);
		expect(sources).toHaveLength(COUNT);
		expect(sources.find(({ path }) => path === join(dir, EDIT_TARGET.path))?.content).toBe(
			EDIT_TARGET.baseline,
		);
	});

	it("records exactly the classes it holds, the edit target's included", async () => {
		const dir = join(testProject(), "tree");
		await prepareTree(dir, COUNT);
		const classes = await fixtureClasses(dir);
		const text = (await loadSources(dir)).map(({ content }) => content).join("\n");
		expect(classes).toEqual(expect.arrayContaining([...EDIT_TARGET.classes]));
		for (const name of classes) expect(text).toContain(name);
	});

	it("drops an edit a killed run left behind, without regenerating", async () => {
		const dir = join(testProject(), "tree");
		await prepareTree(dir, COUNT);
		const target = join(dir, EDIT_TARGET.path);
		writeFileSync(target, editStream().next().content);
		expect(await prepareTree(dir, COUNT)).toBe(false);
		expect(readFileSync(target, "utf8")).toBe(EDIT_TARGET.baseline);
	});

	it("rewrites an engine's entry, so a changed entry cannot be measured stale", async () => {
		const dir = join(testProject(), "tree");
		await prepareTree(dir, COUNT);
		const { name, content } = ENGINES.tailwind.config;
		writeFileSync(join(dir, name), "/* stale */\n");
		expect(await prepareTree(dir, COUNT)).toBe(false);
		expect(readFileSync(join(dir, name), "utf8")).toBe(content(SOURCE_GLOB));
	});

	it("is regenerated when its manifest does not match, or when forced", async () => {
		const dir = join(testProject(), "tree");
		await prepareTree(dir, COUNT);
		const manifest = join(dir, "manifest.json");
		const whole = JSON.parse(readFileSync(manifest, "utf8"));
		writeFileSync(manifest, JSON.stringify({ ...whole, generator: "an older generator" }));
		expect(await prepareTree(dir, COUNT)).toBe(true);
		writeFileSync(manifest, "{ half-writ");
		expect(await prepareTree(dir, COUNT)).toBe(true);
		expect(await prepareTree(dir, COUNT)).toBe(false);
		expect(await prepareTree(dir, COUNT, { force: true })).toBe(true);
	});

	it("is the same for the seed, byte for byte", async () => {
		const root = testProject();
		const read = async (dir: string) => {
			await prepareTree(dir, COUNT);
			const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
				.filter((entry) => entry.isFile())
				.map((entry) => join(entry.parentPath, entry.name))
				.sort();
			return paths.map((path) => [relative(dir, path), readFileSync(path, "utf8")]);
		};
		expect(await read(join(root, "a"))).toEqual(await read(join(root, "b")));
	});
});

describe("the edits a rebuild scenario makes", () => {
	it("each carry a class no edit before them did, in place of the last one's", () => {
		const edits = editStream();
		const made = Array.from({ length: 32 }, () => edits.next());
		expect(new Set(made.map(({ added }) => added)).size).toBe(made.length);
		for (const [at, { content, added }] of made.entries()) {
			expect(content).toContain(added);
			if (at > 0) expect(content).not.toContain(made[at - 1]?.added);
			expect(EDIT_TARGET.classes).not.toContain(added);
		}
	});
});

describe("a session", () => {
	it("on the library tier proves its first edit fresh, or refuses to open", async () => {
		const dir = join(testProject(), "tree");
		await prepareTree(dir, COUNT);
		const engine = await loadEngine("unocss");
		const session = await openSession(engine, dir, "library");
		await session.edit();
		// The library tier edits its own copy of the tree, not the one on disk.
		expect(readFileSync(join(dir, EDIT_TARGET.path), "utf8")).toBe(EDIT_TARGET.baseline);
		await session.close();

		// A cache that serves its first build forever: what the probe is for.
		const stale: typeof engine = {
			...engine,
			adapter: {
				...engine.adapter,
				async createEngine(setup) {
					const library = await engine.adapter.createEngine(setup);
					let first: Promise<{ css: string }> | undefined;
					return { build: (sources) => (first ??= library.build(sources)), scan: library.scan };
				},
			},
		};
		await expect(openSession(stale, dir, "library")).rejects.toThrow(
			"the library rebuild did not emit a rule",
		);
	});

	it("on the watched tier puts the edit target's baseline back when it closes", async () => {
		const dir = join(testProject(), "tree");
		await prepareTree(dir, COUNT);
		const target = join(dir, EDIT_TARGET.path);
		const session = await openSession(await loadEngine("unocss"), dir, "watched");
		await session.edit();
		expect(readFileSync(target, "utf8")).not.toBe(EDIT_TARGET.baseline);
		await session.close();
		expect(readFileSync(target, "utf8")).toBe(EDIT_TARGET.baseline);
	});
});

describe("a watched engine", () => {
	it("reads every file reported since the last build, not only the last one", async () => {
		const watched = await createWatchedEngine({ sources: [] });
		watched.changed?.("a.tsx", '<div class="flex" />');
		watched.changed?.("b.tsx", '<div class="grid" />');
		const { css } = await watched.build();
		for (const name of ["flex", "grid"]) expect(hasRuleFor(css ?? "", name), name).toBe(true);
	});
});

describe("the bench's options", () => {
	it("refuse a count that would measure nothing", () => {
		for (const value of ["0", "-1", "1.5", "many", ""]) {
			expect(() => positiveOption(value, "runs"), value).toThrow("--runs");
		}
		expect(positiveOption("3", "runs")).toBe(3);
	});

	it("refuse a size no tree has, and a list with nothing in it", () => {
		expect(listOption("1k, 10k", "size", SIZE_IDS)).toEqual(["1k", "10k"]);
		expect(() => listOption("2k", "size", SIZE_IDS)).toThrow('unknown size "2k"');
		expect(() => listOption(",", "size", SIZE_IDS)).toThrow("no size given");
	});

	it("take the default sizes and every engine when none are given", () => {
		expect(sizesOption(undefined)).toEqual([...DEFAULT_SIZES]);
		expect(sizesOption("50k")).toEqual(["50k"]);
		expect(enginesOption(undefined)).toEqual(ENGINE_IDS);
		expect(enginesOption("tailwind,unocss")).toEqual(["tailwind", "unocss"]);
		expect(() => enginesOption("lightningcss")).toThrow('unknown engine "lightningcss"');
	});

	it("refuse a command line that leaves out a required one", () => {
		const options = {
			size: { type: "string", required: true },
			phase: { type: "string", default: "cold" },
		} as const;
		expect(() => readOptions(options, { args: [] })).toThrow("--size must be given");
		expect(readOptions(options, { args: ["--", "--size=1k"] }).values).toEqual({
			size: "1k",
			phase: "cold",
		});
	});
});

describe("an entry point", () => {
	const ENTRIES = {
		"cli-bench.mjs": () => import("../../bench/src/cli-bench.mjs"),
		"fixtures.mjs": () => import("../../bench/src/fixtures.mjs"),
		"measure.mjs": () => import("../../bench/src/measure.mjs"),
		"profile.mjs": () => import("../../bench/src/profile.mjs"),
		"record.mjs": () => import("../../bench/src/record.mjs"),
		"run.mjs": () => import("../../bench/src/run.mjs"),
	};

	it.each(Object.entries(ENTRIES))("%s runs nothing when it is imported", async (_, load) => {
		// A script that ran on import would read this process's argv, print, or
		// exit; a fresh module registry makes the import a first one.
		const write = vi.spyOn(process.stdout, "write");
		const out = consoleFromHere();
		await freshImport<unknown>(load);
		expect(write).not.toHaveBeenCalled();
		expect(out.logs).toEqual([]);
		expect(out.errors).toEqual([]);
	});

	it("run.mjs keeps the fastest cold sample, without its phase", () => {
		const sample = (coldMs: number, maxRssKb: number): ColdResult => ({
			engine: "unocss",
			label: "UnoCSS",
			version: "1.0.0",
			size: "1k",
			phase: "cold",
			coldMs,
			files: 1,
			sourceBytes: 1,
			cssBytes: 1,
			minifiedBytes: 1,
			covered: 1,
			coverageOf: 1,
			maxRssKb,
		});
		const { phase: _phase, ...fastest } = sample(80, 3);
		expect(fastestCold([sample(90, 1), sample(80, 3), sample(85, 2)])).toEqual(fastest);
	});

	it("cli-bench.mjs times only the engines it is given", () => {
		const timed = commands("/tree", ["unocss"]);
		expect(timed.map(({ id }) => id)).toEqual(["unocss"]);
		expect(timed[0]?.out).toBe(join("/tree", ".bench-out/unocss.css"));
		expect(timed[0]?.args).toContain(SOURCE_GLOB);
	});

	it("profile.mjs counts self time per function, per rebuild, slowest first", () => {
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
