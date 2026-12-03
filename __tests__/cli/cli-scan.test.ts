/**
 * `rainbowindex scan` (src/cli/scan.ts): what the scanner extracts from each
 * file, printed per file. What it extracts is the scanner's suites'
 * (__tests__/scanner); this is the command's printing of it.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cliContext } from "../../src/cli/context.js";
import { scanFiles } from "../../src/cli/scan.js";
import { collect } from "../../src/report.js";
import { optionsFor, parsed } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";
import { testProject } from "../helpers/test-project.js";

const out = captureTerminal();

/** Run `scan` over the project's `.tsx` files in `root`, as the command line runs it. */
const scan = (root: string) =>
	parsed(["scan", "src/**/*.tsx"]).runWith(cliContext(root, { stdio: out }));

describe("scanFiles", () => {
	it("prints one block per file, classes sorted", async () => {
		await scan(
			testProject({
				"src/App.tsx": '<div className="p-4 flex" />',
				"src/Empty.tsx": "",
				"src/One.tsx": '<div className="grid" />',
			}),
		);
		expect(out.logs).toEqual([
			"src/App.tsx (2 classes)",
			"  flex",
			"  p-4",
			"src/Empty.tsx (0 classes)",
			"src/One.tsx (1 class)",
			"  grid",
		]);
	});

	it("prints a scanner warning to stderr, set in under its file", async () => {
		await scan(testProject({ "src/Long.tsx": `const data = "${"x".repeat(10_001)}";\n` }));
		expect(out.printedCodes()).toEqual(["RI-1411"]);
		expect(out.errors[0]).toMatch(/^ {2}\[RI-1411\] /);
	});

	it("says each warning through the context's report, with the file it is about", async () => {
		const root = testProject({ "src/Long.tsx": `const data = "${"x".repeat(10_001)}";\n` });
		const heard = collect();
		await scanFiles(
			optionsFor("scan", { globs: ["src/**/*.tsx"] }),
			cliContext(root, { report: heard, stdio: out }),
		);
		expect(heard.found.map(({ code, file }) => ({ code, file }))).toEqual([
			{ code: "RI-1411", file: join(root, "src/Long.tsx") },
		]);
		expect(out.errors).toEqual([]);
	});

	it("reports a glob that matches nothing", async () => {
		await expect(scan(testProject())).rejects.toThrow(
			throwsDiagnostic("RI-1401", 'No files matched "src/**/*.tsx"'),
		);
	});
});
