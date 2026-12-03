/**
 * The published surface of the package.
 *
 * A published name is a promise: before 1.0 a removal is a minor's and is said
 * in the release notes, from 1.0 it is a major's. The package commits its
 * surface as `public-api.txt`, and `scripts/public-api.mjs --check` fails when
 * a recorded name has left — adding one passes, because adding breaks nobody.
 * The script reads sources, not `dist/`, so the check runs here, in `pnpm
 * test`, and every gate that runs the suite runs it.
 *
 * What a snapshot of present names cannot say is that a name must stay absent;
 * the root's two such rules are below it.
 */

import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entryExports } from "../../scripts/lib/exports.mjs";
import { PACKAGES, recordedOf, removedNames } from "../../scripts/public-api.mjs";
import * as root from "../../src/entries/index.js";
import { repoPath } from "../helpers/repo.js";
import { testProject } from "../helpers/test-project.js";

const SCRIPT = repoPath("scripts/public-api.mjs");

/** The script run from a directory that is not the package, so only its arguments choose. */
const run = (args: readonly string[]) =>
	spawnSync(process.execPath, [SCRIPT, ...args], { cwd: tmpdir(), encoding: "utf8" });

describe("the published surface", () => {
	// In process, with the script's own reading and its own rule: a recorded
	// name the sources no longer publish fails, and a new one does not.
	for (const name of ["rainbowindex"] as const) {
		it(`${name} still publishes every name its public-api.txt records`, async () => {
			const recorded = recordedOf(name);
			expect(recorded, `${name} has no public-api.txt: run its api:update`).not.toBeNull();
			expect(removedNames(recorded ?? [], await PACKAGES[name].surface())).toEqual([]);
		});
	}

	it("records the browser condition's own surface, which the root's default condition does not see", async () => {
		// `.` resolves to `src/entries/browser.ts` under `browser`: a hand-picked
		// subset of the Node entry. Read through `default` alone, a name taken out
		// of the browser entry stays recorded under `.` and the check passes.
		const { values, types } = entryExports(repoPath("src/entries/browser.ts"));
		const browser = [...new Set([...values, ...types])]
			.sort()
			.map((n) => `export\t.[browser]\t${n}`);
		const surface = await PACKAGES.rainbowindex.surface();
		expect(surface.filter((line) => line.startsWith("export\t.[browser]\t"))).toEqual(browser);
		expect(removedNames(browser, recordedOf("rainbowindex") ?? [])).toEqual([]);
	});

	it("refuses a package it does not record, naming the ones it does", () => {
		const result = run(["--package=registry", "--check"]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("is not a package this records: rainbowindex.");
	});

	it("records each entry's own default, and only its own", async () => {
		const surface = await PACKAGES.rainbowindex.surface();
		expect(surface).toContain("export\t.\tdefault");
		expect(surface).toContain("export\t./unplugin\tdefault");
		expect(recordedOf("rainbowindex")).toContain("export\t./unplugin\tdefault");
	});
});

describe("how an entry's names are read", () => {
	const files = {
		"plugin.ts": "export default 1;\nexport const named = 1;\n",
		"star.ts": 'export * from "./plugin.ts";\n',
		"from.ts": 'export { default } from "./plugin.ts";\n',
		"renamed.ts": "const x = 1;\nexport { x as default };\n",
		"both.ts": 'export * from "./plugin.ts";\nexport { default } from "./plugin.ts";\n',
	};
	const values = (file: string) => entryExports(join(testProject(files), file)).values.sort();

	it("reads a default written as `export { … as default }` or `export { default } from`", () => {
		expect(values("renamed.ts")).toEqual(["default"]);
		expect(values("from.ts")).toEqual(["default"]);
		expect(values("both.ts")).toEqual(["default", "named"]);
	});

	it("reads the names a destructuring export binds", () => {
		const file = join(
			testProject({ "module.ts": "export const [a, { b }, , c] = d;\n" }),
			"module.ts",
		);
		expect(entryExports(file).values).toEqual(["a", "b", "c"]);
	});

	it("takes no default through `export *`, which does not carry one", () => {
		expect(values("star.ts")).toEqual(["named"]);
	});

	it("names the file when an export is a form it does not read", () => {
		for (const statement of [
			"export = x;",
			"export namespace N {}",
			"export import b = a.b;",
			'export * from "a-package";',
		]) {
			const file = join(testProject({ "module.ts": `${statement}\n` }), "module.ts");
			expect(() => entryExports(file), statement).toThrow(
				`${file}: \`${statement}\` is an export this does not read`,
			);
		}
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
