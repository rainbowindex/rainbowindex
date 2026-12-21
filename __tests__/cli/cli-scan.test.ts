/**
 * `rainbowindex scan` (src/cli/scan.ts): what the scanner extracts from each
 * file, printed per file. What it extracts is the scanner's suites'
 * (__tests__/scanner); this is the command's printing of it.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanFiles } from "../../src/cli/scan.js";
import { pastLineLimit } from "../helpers/engine/candidates.js";
import { captureCommands, optionsFor } from "../helpers/engine/cli.js";
import { hearing, throwsDiagnostic } from "../helpers/kit/diagnostics.js";
import { testProject } from "../helpers/fs/test-project.js";

const cli = captureCommands();

/** Run `scan` over the project's `.tsx` files in `root`, as the command line runs it. */
const scan = (root: string) => cli.run(root, ["scan", "src/**/*.tsx"]);

/** A source whose one line is longer than the scan reads: RI-1411. */
const LONG = { "src/Long.tsx": `const data = "${pastLineLimit()}";\n` };

describe("scanFiles", () => {
	it("prints one block per file, classes sorted", async () => {
		await scan(
			testProject({
				"src/App.tsx": '<div className="p-4 flex" />',
				"src/Empty.tsx": "",
				"src/One.tsx": '<div className="grid" />',
			}),
		);
		expect(cli.logs).toEqual([
			"src/App.tsx (2 classes)",
			"  flex",
			"  p-4",
			"src/Empty.tsx (0 classes)",
			"src/One.tsx (1 class)",
			"  grid",
		]);
	});

	it("prints a scanner warning to stderr, set in under its file", async () => {
		await scan(testProject(LONG));
		expect(cli.printedCodes()).toEqual(["RI-1411"]);
		expect(cli.errors[0]).toMatch(/^ {2}\[RI-1411\] /);
	});

	it("says each warning through the context's report, with the file it is about", async () => {
		const root = testProject(LONG);
		const { found } = await hearing((report) =>
			scanFiles(optionsFor("scan", { globs: ["src/**/*.tsx"] }), cli.contextIn(root, { report })),
		);
		expect(found.map(({ code, file }) => ({ code, file }))).toEqual([
			{ code: "RI-1411", file: join(root, "src/Long.tsx") },
		]);
		expect(cli.errors).toEqual([]);
	});

	it("reports a glob that matches nothing", async () => {
		await expect(scan(testProject())).rejects.toThrow(
			throwsDiagnostic("RI-1401", 'No files matched "src/**/*.tsx"'),
		);
	});
});
