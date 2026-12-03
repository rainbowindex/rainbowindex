/**
 * The bench harness's modules that load rainbowindex through its built entries:
 * the rainbowindex adapter, and the Tailwind parity sweep. They live here because
 * `rainbowindex` and `rainbowindex/editor` resolve to `dist/`.
 */

import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { Adapter } from "../../bench/src/engines/index.mjs";
import type { Source } from "../../bench/src/tree.mjs";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { consoleFromHere } from "../helpers/console.js";
import { repoPath } from "../helpers/repo.js";

const adapterUrl = pathToFileURL(repoPath("bench/src/engines/rainbowindex.mjs")).href;

describe("bench rainbowindex adapter", () => {
	it("builds and scans through the package's public entries", async () => {
		const adapter: Adapter = await import(adapterUrl);
		const sources: Source[] = [
			{ path: "a.tsx", content: '<div className="flex p-4" />' },
			{ path: "b.tsx", content: '<div className="grid" />' },
		];
		// The library tier's setup, as the harness hands it over (`bench/src/harness.mjs`).
		const engine = await adapter.createEngine({
			sources,
			configText: '@import "rainbowindex/tailwind.css";\n',
			configPath: repoPath("bench/entry.css"),
			dir: repoPath("bench"),
		});
		await engine.scan(sources);
		const { css } = await engine.build(sources);
		for (const name of ["flex", "p-4", "grid"]) expect(hasRuleFor(css, name), name).toBe(true);
	});
});

describe("bench parity sweep", () => {
	it("runs nothing when it is imported, and groups the gaps it finds by family", async () => {
		// Run, it loads Tailwind's design system and compiles 23,000 classes.
		const out = consoleFromHere();
		const { gapsByFamily } = await import("../../bench/src/parity.mjs");
		expect(out.logs).toEqual([]);
		expect(
			gapsByFamily(["ring-inset", "ring-offset-1", "-translate-x-1", "ring-offset-2"]),
		).toEqual([
			["ring-offset", 2],
			["ring-inset", 1],
			["translate-x", 1],
		]);
	});
});
