/**
 * Where a framework's template puts the entry, and where no candidate path
 * names it: every command finds the same file. The setup and the history of the
 * lookup are surfaces.ts's.
 */

import { runPlan } from "../../../src/cli/plan.js";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cliContext } from "../../../src/cli/context.js";
import { planTokens } from "../../../src/cli/generate-tokens.js";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { findCSSEntry } from "../../helpers/entry-kind.js";
import { entryOnDisk } from "../../helpers/entry-lookup.js";
import { DISCARD } from "../../../src/report.js";
import { optionsFor } from "../../helpers/cli.js";
import { captureTerminal } from "../../helpers/console.js";
import { read, testProject, write } from "../../helpers/test-project.js";
import { asANewProcess, surfacesOf, THEME } from "./surfaces.js";

const out = captureTerminal();

let root: string;

beforeEach(() => {
	root = testProject({}, { perTest: true });
});

const { runBuild } = surfacesOf(() => root, out);

describe("every command finds the entry a framework's template makes", () => {
	it.each([
		["TanStack Start", "src/styles/app.css"],
		["React Router", "app/tailwind.css"],
		["Remix", "app/styles/app.css"],
		["Nuxt", "assets/css/main.css"],
		["Next.js with a src folder", "src/app/globals.css"],
		["Laravel", "resources/css/app.css"],
	])("%s: %s", async (_framework, entry) => {
		write(root, entry, THEME);
		write(root, "src/App.tsx", '<div className="bg-zebra-500" />');

		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.cssFile).toBe(join(root, entry));
		expect(build.css).toContain(".bg-zebra-500");

		expect(findCSSEntry(root)).toBe(join(root, entry));

		await runPlan(planTokens, optionsFor("generate-tokens"), cliContext(root, { stdio: out }));
		const tokens = read(root, "rainbowindex-tokens.ts");
		expect(tokens).toContain(`from ${entry}.`);
		expect(tokens).toContain("zebra");
	});
});

describe("an entry no candidate path names", () => {
	it("is found by build as it is by add, by walking the tree", async () => {
		write(root, "src/css/theme/main.css", THEME);
		expect((await runBuild()).cssFile).toBe(join(root, "src/css/theme/main.css"));
	});

	it("is found by the lint rules too, by the same walk", () => {
		// They used to stop at the candidate paths and answer null, so every lint
		// rule in a project whose entry lives here went silent while `build`
		// compiled it. The walk is read once per project and kept, which is what
		// makes it affordable for a question asked once per linted file.
		write(root, "src/css/theme/main.css", THEME);
		expect(findCSSEntry(root)).toBe(join(root, "src/css/theme/main.css"));

		asANewProcess();
		const theme = getProjectTheme({ cwd: root });
		expect(theme?.inspector.validate("bg-zebra-500")).toEqual({ ok: true });
	});

	it("loses to a candidate path, which is probed first", async () => {
		write(root, "aaa/first.css", THEME);
		write(root, "app/app.css", THEME);
		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "app/app.css"));
	});
});
