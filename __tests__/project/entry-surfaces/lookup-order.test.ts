/**
 * What the lookup found besides the entry — a candidate it passed over
 * (RI-1620), one it could not read (RI-1404), a second entry (RI-1619) — in the
 * order each surface says it, among what the surface says of its own. The
 * setup is surfaces.ts's.
 *
 * Every surface reads the lookup's findings the one way (`findingsAbout`),
 * and the order is part of what a reader sees, so it is pinned here: the
 * findings first, in the lookup's order, ahead of anything built from the
 * entry, and on the surface's own channel rather than through the entry's
 * sink, so no `ri-disable` in the entry reaches them — none of them is about
 * its text. `add`, `migrate` and `init` say them as `build` does, RI-1620
 * included. The PostCSS plugin says them file by file: RI-1620 on the
 * candidate's pass, the rest on the entry's.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildCSS } from "../../../src/cli/build.js";
import { cliContext } from "../../../src/cli/context.js";
import { loadProjectAnalysis } from "../../../src/cli/theme-read.js";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { entryOnDisk } from "../../helpers/entry-lookup.js";
import { IS_DEV } from "../../../src/runtime.js";
import { collect } from "../../../src/report.js";
import { optionsFor } from "../../helpers/cli.js";
import { codesOf } from "../../helpers/diagnostics.js";
import { runPostcssFile } from "../../helpers/postcss.js";
import { testProject } from "../../helpers/test-project.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "../entry-model.shapes.js";

let root: string;

beforeEach(() => {
	// The barrel on the first candidate path, passed over (RI-1620); a folder on
	// the second, which cannot be read (RI-1404); the walk's entry in `docs/`,
	// which raises advice of its own (RI-1105); and the token file, a second
	// entry beside it (RI-1619).
	root = testProject(
		{
			"src/index.css": ALIAS_BARREL,
			"src/styles/tokens.css": ALIAS_TOKENS,
			"docs/demo.css": "@color {\n\tadmin: 0.2 30;\n\tstray: zebra-crossing;\n}\n",
			"src/App.tsx": '<div className="bg-brand-500 rounded-card bg-admin-500" />',
		},
		{ perTest: true },
	);
	mkdirSync(join(root, "src/style.css"));
});

const ENTRY = "docs/demo.css";

describe("the lookup's diagnostics, in each surface's order", () => {
	beforeAll(() => {
		expect(IS_DEV, "these run in development, where RI-1619 is read").toBe(true);
	});

	it("build", async () => {
		const said = collect();
		const built = await buildCSS(
			optionsFor("build", { globs: ["src/**/*.tsx"] }),
			cliContext(root, { report: said }),
		);
		expect(built.cssFile).toBe(join(root, ENTRY));
		expect(codesOf(said)).toEqual(["RI-1620", "RI-1404", "RI-1619", "RI-1105"]);
	});

	it("the generate-* commands", async () => {
		const said = collect();
		await loadProjectAnalysis({}, cliContext(root, { report: said }));
		expect(codesOf(said)).toEqual(["RI-1620", "RI-1404", "RI-1619", "RI-1105"]);
	});

	it("add, migrate and init", () => {
		const said = collect();
		expect(entryOnDisk(root, said)).toBe(join(root, ENTRY));
		expect(codesOf(said)).toEqual(["RI-1620", "RI-1404", "RI-1619"]);
	});

	it("the lint rules' session", () => {
		const session = getProjectTheme({ cwd: root });
		expect(codesOf(session?.diagnostics ?? [])).toEqual([
			"RI-1620",
			"RI-1404",
			"RI-1619",
			"RI-1105",
		]);
	});

	it("the PostCSS plugin, on the entry's pass and on the barrel's", async () => {
		const pass = (from: string) => runPostcssFile(root, from);
		const entry = codesOf(await pass(ENTRY));
		const barrel = codesOf(await pass("src/index.css"));
		expect({ entry, barrel }).toEqual({
			entry: ["RI-1404", "RI-1619", "RI-1105"],
			barrel: ["RI-1620"],
		});
	});
});
