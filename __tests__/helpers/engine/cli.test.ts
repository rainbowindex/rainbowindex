import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../../../src/cli/main.js";
import { buildIn, captureCommands, recordingRunner } from "./cli.js";
import { captureConsole } from "../kit/console.js";
import { throwsDiagnostic } from "../kit/diagnostics.js";
import { entry, read, testProject } from "../fs/test-project.js";

describe("recordingRunner", () => {
	it("records every command in place of running it, and scaffolds what a create would write", async () => {
		const root = testProject();
		const runner = recordingRunner({ scaffold: { target: "app", files: { "a.txt": "a" } } });
		await runner.run("pnpm", ["create", "vite", "app"], root);
		await runner.run("pnpm", ["add", "rainbowindex"], root);
		expect(runner.runs).toEqual([
			{ command: "pnpm", args: ["create", "vite", "app"], cwd: root },
			{ command: "pnpm", args: ["add", "rainbowindex"], cwd: root },
		]);
		expect(read(join(root, "app"), "a.txt")).toBe("a");
	});
});

describe("captureCommands", () => {
	const cli = captureCommands();

	it("runs a command line in a project, printing into the capture", async () => {
		const root = testProject({
			"src/index.css": entry("@color { brand: oklch(0.7 0.2 250); }\n"),
			"src/App.tsx": '<div className="bg-brand" />',
		});
		await cli.run(root, ["build", "--css", "src/index.css"]);
		expect(cli.stdout.join("")).toContain(".bg-brand");
		expect(cli.printedCodes()).toEqual([]);
	});

	it("hands each context an empty environment and a runner that records", () => {
		const context = cli.contextIn(testProject());
		// Online, whatever the shell running the suite says.
		expect(context.offline).toBe(false);
		expect("runs" in context.runner).toBe(true);
		expect(cli.contextIn(testProject(), { env: { RI_OFFLINE: "1" } }).offline).toBe(true);
	});

	it("rejects with the stop a command makes", async () => {
		await expect(cli.run(testProject(), ["build", "--css", "nope.css"])).rejects.toThrow(
			throwsDiagnostic("RI-1605"),
		);
	});
});

describe("main, as the suites run it", () => {
	const out = captureConsole();

	it("answers the code the binary exits with: 0 once it has ended, 1 for a stop", async () => {
		const root = testProject();
		expect(await main(["--version"], root)).toBe(0);
		expect(out.logs).toHaveLength(1);
		expect(await main(["--nope"], root)).toBe(1);
		expect(out.printedCodes()).toEqual(["RI-1621"]);
	});

	describe("with a capture's contexts", () => {
		const cli = captureCommands();

		it("runs the command through them, printing into the capture", async () => {
			const root = testProject({
				"src/index.css": entry("@color { brand: oklch(0.7 0.2 250); }\n"),
				"src/App.tsx": '<div className="bg-brand" />',
			});
			const argv = ["build", "--css", "src/index.css"];
			expect(await main(argv, root, undefined, cli.contextIn)).toBe(0);
			expect(cli.stdout.join("")).toContain(".bg-brand");
			expect(out.logs).toEqual([]);
		});

		it("prints the stop a command makes to the console, as the binary ends the run", async () => {
			const argv = ["build", "--css", "nope.css"];
			expect(await main(argv, testProject(), undefined, cli.contextIn)).toBe(1);
			expect([cli.printedCodes(), out.printedCodes()]).toEqual([[], ["RI-1605"]]);
		});
	});
});

describe("buildIn", () => {
	it("answers what build's compile built, and what it said", async () => {
		const root = testProject({
			"src/index.css": entry("@color { brand: oklch(0.7 0.2 250); }\n"),
			"src/App.tsx": '<div className="bg-brand" />',
		});
		const { value, codes } = await buildIn(root, { cssFile: "src/index.css" });
		expect(value.css).toContain(".bg-brand");
		expect(value.cssFile).toBe(join(root, "src/index.css"));
		expect(codes).toEqual([]);
	});
});
