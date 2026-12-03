/**
 * `rainbowindex build` (src/cli/build.ts) and the entry read every command
 * shares (cli/theme-read.ts): which stylesheet a project builds from, what a
 * build prints about what it could not do, and that it compiles what the
 * PostCSS plugin compiles for the same project. Where the lookup finds an
 * entry, asked of every surface, is project/entry-surfaces/'s; how the command
 * line reaches `buildCSS` is cli-args.test.ts's.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type BuildOptions, buildCSS } from "../../src/cli/build.js";
import { cliContext } from "../../src/cli/context.js";
import { loadProjectAnalysis } from "../../src/cli/theme-read.js";
import { readProjectEntry } from "../../src/compile/client-theme.js";
import { diagnosticUrl } from "../../src/diagnostics.js";
import { nodeReading } from "../../src/project/project.js";
import { resetSafelistDiscoveryCache } from "../../src/scanner/package-discovery.js";
import { optionsFor } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { codesOf, messagesOf, throwsDiagnostic, withCode } from "../helpers/diagnostics.js";
import { consumer, dependency } from "../helpers/package-layout.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";

const out = captureTerminal();

/** The context a command runs with in `root`, printing into `out`. */
const contextIn = (root: string) => cliContext(root, { stdio: out });

/** Build `root` with `extra` over the parser's defaults. */
const build = (root: string, extra: Partial<BuildOptions> = {}) =>
	buildCSS(optionsFor("build", extra), contextIn(root));

afterEach(() => {
	resetSafelistDiscoveryCache();
});

describe("buildCSS reads the entry as the project's lookup does", () => {
	it("reads an explicit --css file, its BOM stripped", async () => {
		const root = testProject({
			"src/app.css": `﻿${ACTIVATE}@color { brand: oklch(0.7 0.2 250); }\n`,
			"src/App.tsx": '<div className="bg-brand" />',
		});
		const built = await build(root, { cssFile: "src/app.css", globs: ["src/**/*.tsx"] });
		expect(built.cssFile).toBe(join(root, "src/app.css"));
		expect(built.css).toContain("--color-brand");
		// The text the build reads starts at the import: a mark left in front of
		// it is a character the activation scan does not skip.
		const { sheet, findings } = readProjectEntry(nodeReading(root, { named: "src/app.css" }));
		const { inlined } = sheet;
		expect(inlined.css.startsWith("@import")).toBe(true);
		expect(inlined.css).not.toContain("﻿");
		expect(messagesOf(inlined)).toEqual([]);
		expect(findings).toEqual([]);
	});

	it("rejects an explicit --css file that does not exist, naming the path it resolved", async () => {
		const root = testProject();
		await expect(build(root, { cssFile: "nope.css" })).rejects.toThrow(
			throwsDiagnostic("RI-1605", `CSS input file not found: ${join(root, "nope.css")}`),
		);
	});

	it("rejects a CSS file over the size limit", async () => {
		const root = testProject({ "big.css": "a".repeat(5_242_881) });
		await expect(build(root, { cssFile: "big.css" })).rejects.toThrow(
			throwsDiagnostic("RI-1019", "exceeds 5 MB limit"),
		);
	});

	it("builds from no entry, silently, when auto-detection finds nothing", async () => {
		const root = testProject({ "src/App.tsx": '<div className="p-4" />' });
		const built = await build(root);
		expect(built).toMatchObject({ cssFile: null, imports: [], restsOn: [] });
		expect(built.css).toContain(".p-4");
		expect(readProjectEntry(nodeReading(root)).findings).toEqual([]);
	});

	it("auto-detects a candidate that activates Rainbow Index, and lists what it imports", async () => {
		const root = testProject({
			"src/index.css": `${ACTIVATE}@import "./theme.css";\n`,
			"src/theme.css": "@color { brand: oklch(0.7 0.2 250); }\n",
		});
		const built = await build(root);
		expect(built.cssFile).toBe(join(root, "src/index.css"));
		expect(built.imports).toEqual([join(root, "src/theme.css")]);
	});

	it("skips a candidate without directives and warns about an unreadable one", async () => {
		const root = testProject({ "src/styles.css": ".plain { color: red; }\n" });
		mkdirSync(join(root, "src/index.css"), { recursive: true });
		expect((await build(root)).cssFile).toBeNull();
		// The unreadable candidate (RI-1404), what the lookup found, ahead of
		// what an empty project says.
		expect(out.printedCodes()).toEqual(["RI-1404", "RI-1401", "RI-1603"]);
	});
});

describe("loadProjectAnalysis", () => {
	it("resolves directives, and names the entry from the project root", async () => {
		const root = testProject({
			"src/app.css": `${ACTIVATE}@weight { bold: 700; }\n@fluid { min: 20rem; }\n`,
		});
		const { analysis, source } = await loadProjectAnalysis(
			{ cssFile: "src/app.css" },
			contextIn(root),
		);
		expect(analysis.theme.weights).toEqual({ bold: 700 });
		expect(analysis.theme.fluid.min).toBe("20rem");
		expect(source).toBe("src/app.css");
	});

	it("prints the analysis's warnings, the import's among them and last, once each", async () => {
		// Where every surface merges them: the import's after the analysis's own,
		// through the entry's `ri-disable` comments (compile/analyze.ts).
		const root = testProject({
			"src/app.css": `${ACTIVATE}@import "./gone.css";\n@color { brand: nonsense; }\n`,
		});
		const { analysis } = await loadProjectAnalysis({ cssFile: "src/app.css" }, contextIn(root));
		// Each message once, and under the first message of each code, its page.
		const messages = out.printed();
		expect(codesOf(messages).at(-1)).toBe("RI-1041");
		expect(messagesOf(analysis).length).toBeGreaterThan(1);
		expect(messages).toEqual(messagesOf(analysis));
		expect(out.errors.at(-1)).toBe(`  ${diagnosticUrl("RI-1041")}`);
	});

	it("says there was no entry when none is found", async () => {
		expect((await loadProjectAnalysis({}, contextIn(testProject()))).source).toBe(
			"no CSS entry found",
		);
	});
});

describe("buildCSS", () => {
	it("compiles the classes its @source finds", async () => {
		const root = testProject({
			"src/App.tsx": '<div className="flex p-4" />',
			"src/index.css": `${ACTIVATE}@source "./src/**/*.tsx";\n`,
		});
		const result = await build(root, { cssFile: "src/index.css" });
		expect(result.css).toContain(".flex");
		expect(result.cssFile).toBe(join(root, "src/index.css"));
	});

	it("reports a glob it will not scan", async () => {
		const root = testProject({ "src/App.tsx": '<div className="flex" />' });
		await build(root, { globs: ["../outside/**/*.tsx", "src/**/*.tsx"] });
		expect(out.printedCodes()).toEqual(["RI-1404"]);
		expect(withCode(out.printed(), "RI-1404")).toEqual([
			expect.stringContaining("CLI glob pattern rejected"),
		]);
	});

	it("warns that the CLI cannot expand @apply", async () => {
		const root = testProject({
			"src/App.tsx": '<div className="flex" />',
			"src/index.css": `${ACTIVATE}.card { @apply flex; }\n`,
		});
		await build(root, { cssFile: "src/index.css", globs: ["src/**/*.tsx"] });
		expect(out.printedCodes()).toEqual(["RI-1009"]);
	});

	it("explains an empty build with no globs and no @source", async () => {
		await build(testProject());
		expect(withCode(out.printed(), "RI-1603")).toEqual([
			expect.stringContaining("No source files were scanned"),
		]);
	});

	it("explains an empty build when the patterns match nothing, naming the entry", async () => {
		const root = testProject({ "src/index.css": `${ACTIVATE}@source "./nothing/**/*.tsx";\n` });
		await build(root, { cssFile: "src/index.css" });
		expect(withCode(out.printed(), "RI-1603")).toEqual([
			expect.stringMatching(/No utility classes were found[\s\S]*CSS input:/),
		]);
	});

	it("compiles a dependency's safelist, as the PostCSS plugin does for the same project", async () => {
		const root = testProject({
			...consumer({ lib: "1.0.0" }),
			...dependency("lib", ["./dist/*.mjs"], {
				files: { "dist/library.mjs": 'export const C = safelist("underline");' },
			}),
			"src/App.tsx": '<div className="p-4" />',
		});
		const { css } = await build(root);
		expect(css).toContain(".p-4");
		expect(css).toContain(".underline");
	});
});
