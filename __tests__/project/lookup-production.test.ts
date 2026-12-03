/**
 * RI-1619 is a development diagnostic, and a production build does not pay for
 * it.
 *
 * A second entry beside a *named* one is found by reading what the lookup
 * would have compared the name with — every candidate path, and the walk behind
 * them — which is work the answer itself never needs: the name is the answer.
 * Here the runtime says production, and the walk must not run.
 */

import * as fs from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { entryOnDisk } from "../helpers/entry-lookup.js";
import { BRAND_THEME } from "../helpers/fixture-css.js";
import { codesOf } from "../helpers/diagnostics.js";
import { testProject } from "../helpers/test-project.js";
import { collect, type Collector } from "../../src/report.js";

vi.mock("../../src/runtime.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../src/runtime.js")>()),
	IS_DEV: false,
	devWarn: () => {},
	DEV_CONSOLE: { report: () => {} },
}));

vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs")>();
	return { ...actual, default: actual, readdirSync: vi.fn(actual.readdirSync) };
});

const THEME = BRAND_THEME;

let dir: string;
let said: Collector;
beforeEach(() => {
	said = collect();
});

/** The test's project, holding `files`, with nothing of it listed yet. */
function project(files: Readonly<Record<string, string>>): void {
	dir = testProject(files, { perTest: true });
	vi.mocked(fs.readdirSync).mockClear();
}

it("does not walk the project beside an entry the command names", () => {
	project({
		"styles/app.css": THEME,
		"app/theme.css": "@color {\n\tadmin: 0.18 120;\n}\nh1 {\n\tmargin: 0;\n}\n",
	});
	expect(entryOnDisk(dir, said, { named: "styles/app.css" })).toBe(join(dir, "styles/app.css"));
	expect(fs.readdirSync).not.toHaveBeenCalled();
	expect(codesOf(said), "and says nothing of the second entry").toEqual([]);
});

it("still walks for an entry nothing names, which the answer needs", () => {
	project({ "lib/theme.css": THEME });
	expect(entryOnDisk(dir, said)).toBe(join(dir, "lib/theme.css"));
	expect(fs.readdirSync).toHaveBeenCalled();
});
