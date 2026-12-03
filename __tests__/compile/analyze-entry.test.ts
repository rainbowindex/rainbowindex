/**
 * One path from an entry's text to its analysis, whichever surface reads it.
 *
 * Four surfaces inlined an entry's `@import`s, analyzed the result and merged
 * what the inliner said, and each merged it its own way: the PostCSS plugin and
 * `compileProject` routed RI-1041 through the entry's `ri-disable` comments,
 * `rainbowindex build` and the `generate-*` commands printed it first and raw,
 * and an editor session pushed it straight into its diagnostics. So
 * `/* ri-disable RI-1041 *\/` silenced a missing import under Vite and nowhere
 * else. `analyzeEntry` is the one path now, and these are its three other
 * callers.
 */

import { chmodSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildCSS } from "../../src/cli/build.js";
import { runPlan } from "../../src/cli/plan.js";
import { cliContext } from "../../src/cli/context.js";
import { loadProjectAnalysis } from "../../src/cli/theme-read.js";
import { planTypes } from "../../src/cli/generate-types.js";
import { createEditorSession } from "../../src/editor/session.js";
import { analyzeEntry, analyzeEntryMemo } from "../../src/compile/analyze.js";
import { diagnosticUrl } from "../../src/diagnostics.js";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { forgetProjects } from "../../src/project/project.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { optionsFor, printedMessages } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { codesOf, messagesOf, withCode } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { entry, testProject, write } from "../helpers/test-project.js";

const ENTRY = entry(`@import "./missing.css";\n${BRAND_COLOR}`);
const SILENCED = `/* ri-disable RI-1041 */\n${ENTRY}`;

let dir: string;

const out = captureTerminal();

beforeEach(() => {
	dir = testProject({}, { perTest: true });
	forgetProjects();
});

describe("a `ri-disable RI-1041` in the entry reaches every surface", () => {
	it.each([
		["with no comment, every surface says it", ENTRY, true],
		["with the comment, none of them does", SILENCED, false],
	])("%s", async (_what, entry, said) => {
		write(dir, "src/index.css", entry);

		await buildCSS(optionsFor("build"), cliContext(dir, { stdio: out }));
		expect(codesOf(printedMessages(out.errors)).includes("RI-1041"), "rainbowindex build").toBe(
			said,
		);
		out.clear();

		await runPlan(planTypes, optionsFor("generate-types"), cliContext(dir, { stdio: out }));
		expect(codesOf(printedMessages(out.errors)).includes("RI-1041"), "generate-types").toBe(said);

		const session = createEditorSession({
			css: entry,
			cssPath: join(dir, "src/index.css"),
			resolveImport: createNodeImportResolver({ cwd: dir }),
		});
		expect(codesOf(session.diagnostics).includes("RI-1041"), "an editor session").toBe(said);
	});

	it("prints what the import raised where every surface merges it: after the analysis's own", async () => {
		write(dir, "src/index.css", `${ENTRY}@color {\n\tbrand: nonsense;\n}\n`);
		const { analysis } = await loadProjectAnalysis({}, cliContext(dir, { stdio: out }));
		expect(codesOf(analysis).at(-1)).toBe("RI-1041");
		// Each message, then the link to its code's page once.
		expect(printedMessages(out.errors)).toEqual(messagesOf(analysis));
		expect(out.errors.at(-1)).toBe(`  ${diagnosticUrl("RI-1041")}`);
		// The structured view stays one diagnostic per warning.
		expect(analysis.sink.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(
			messagesOf(analysis),
		);
	});
});

describe("the entry's analysis reads one sheet", () => {
	it("reads a text through the resolver it is handed, as the sheet a surface holds it", () => {
		write(dir, "src/tokens.css", BRAND_COLOR);
		const css = '@import "./tokens.css";\n';
		const from = join(dir, "src/index.css");
		const read = analyzeEntry(css, { imports: createNodeImportResolver({ cwd: dir }), from });
		expect(read.theme.colors.brand).toBeDefined();
		expect(read.inlined.files).toEqual([join(dir, "src/tokens.css")]);
		const sheet = stylesheetOf(css, from, createNodeImportResolver({ cwd: dir }));
		const held = analyzeEntryMemo(sheet);
		expect(held.inlined).toBe(sheet.inlined);
		expect(held.inlined.css).toBe(read.inlined.css);
	});

	it("leaves every import as written with no resolver, and reads none of it", () => {
		write(dir, "src/tokens.css", BRAND_COLOR);
		const css = '@import "./tokens.css";\n';
		const read = analyzeEntry(css, { from: join(dir, "src/index.css") });
		expect(read.inlined).toMatchObject({ css, files: [], unreadImports: [] });
		expect(read.theme.colors.brand).toBeUndefined();
		expect(read.sink.diagnostics).toEqual([]);
	});
});

describe("RI-1041 says why a file that is there was not read", () => {
	/** The one RI-1041 inlining `css` raises, and nothing else. */
	const warningFor = (css: string): string => {
		const inlined = inlineDirectiveImports(css, {
			resolve: createNodeImportResolver({ cwd: dir }),
			from: join(dir, "src/index.css"),
		});
		expect(codesOf(inlined)).toEqual(["RI-1041"]);
		return withCode(inlined, "RI-1041")[0];
	};

	it("names the path to check when nothing is there", () => {
		expect(warningFor('@import "./gone.css";\n')).toContain("check the path");
	});

	it("says a file over the size a stylesheet may be is too large, not missing", () => {
		write(dir, "src/huge.css", `/* ${"x".repeat(6 * 1_048_576)} */\n`);
		const warning = warningFor('@import "./huge.css";\n');
		expect(warning).toMatch(/Couldn't read @import "\.\/huge\.css".*is 6\.0 MB, over the 5 MB/);
		expect(warning).toContain("split the file");
		expect(warning).not.toContain("check the path");
	});

	it.skipIf(process.getuid?.() === 0)("says a file it may not open could not be opened", () => {
		write(dir, "src/locked.css", BRAND_COLOR);
		chmodSync(join(dir, "src/locked.css"), 0o000);
		try {
			const warning = warningFor('@import "./locked.css";\n');
			expect(warning).toMatch(/Couldn't read @import "\.\/locked\.css".*couldn't be opened/);
			expect(warning).toContain("make the file readable");
		} finally {
			chmodSync(join(dir, "src/locked.css"), 0o644);
		}
	});
});
