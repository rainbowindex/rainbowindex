/**
 * The published surface of the package.
 *
 * A published name is a promise: a removal waits for a major and is said in
 * the release notes. The package commits its surface as `public-api.txt`, and
 * `scripts/public-api.mjs --check` fails when a recorded name has left —
 * adding one passes, because adding breaks nobody.
 * The script reads sources, not `dist/`, so the check runs here, in `pnpm
 * test`, and every gate that runs the suite runs it.
 *
 * What a snapshot of present names cannot say is that a name must stay absent;
 * the root's two such rules are below it.
 */

import { describe, expect, it } from "vitest";
import { entryExports } from "../../scripts/lib/exports.mjs";
import { recorded, removedNames, surface } from "../../scripts/public-api.mjs";
import * as root from "../../src/entries/index.js";
import { repoPath } from "../helpers/checkout/repo.js";

describe("the published surface", () => {
	// In process, with the script's own reading and its own rule: a recorded
	// name the sources no longer publish fails, and a new one does not.
	it("still publishes every name its public-api.txt records", async () => {
		const record = recorded();
		expect(record, "there is no public-api.txt: run `pnpm api:update`").not.toBeNull();
		expect(removedNames(record ?? [], await surface())).toEqual([]);
	});

	it("records the browser condition's own surface, which the root's default condition does not see", async () => {
		// `.` resolves to `src/entries/browser.ts` under `browser`: a hand-picked
		// subset of the Node entry. Read through `default` alone, a name taken out
		// of the browser entry stays recorded under `.` and the check passes.
		const { values, types } = entryExports(repoPath("src/entries/browser.ts"));
		const browser = [...new Set([...values, ...types])]
			.sort()
			.map((n) => `export\t.[browser]\t${n}`);
		const current = await surface();
		expect(current.filter((line) => line.startsWith("export\t.[browser]\t"))).toEqual(browser);
		expect(removedNames(browser, recorded() ?? [])).toEqual([]);
	});

	it("records each entry's own default, and only its own", async () => {
		const current = await surface();
		expect(current).toContain("export\t.\tdefault");
		expect(current).toContain("export\t./unplugin\tdefault");
		expect(recorded()).toContain("export\t./unplugin\tdefault");
	});
});

describe("the root entry", () => {
	it("does not export removed framework helpers", () => {
		for (const name of [
			"listProjectPresets",
			"resolveProjectPreset",
			"detectProjectPresetName",
			"runFrameworkRunner",
		]) {
			expect(name in root, name).toBe(false);
		}
	});

	it("does not export a default theme: a theme is what an analysis resolves", () => {
		expect("defaultTheme" in root).toBe(false);
	});
});
