/**
 * `migrate` finds a Tailwind entry wherever `build` would find an entry. The
 * setup and the history of the lookup are surfaces.ts's.
 */

import { runPlan } from "../../../src/cli/plan.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cliContext } from "../../../src/cli/context.js";
import { type MigrateOptions, planMigration } from "../../../src/cli/migrate.js";
import { optionsFor } from "../../helpers/cli.js";
import { captureTerminal } from "../../helpers/console.js";
import { testProject, write } from "../../helpers/test-project.js";
import { TAILWIND, THEME } from "./surfaces.js";
import { throwsDiagnostic } from "../../helpers/diagnostics.js";

const out = captureTerminal();

let root: string;

beforeEach(() => {
	root = testProject({}, { perTest: true });
});

/** Migrate the project at `root`, with `extra` over the parser's options, printing into `out`. */
const migrate = (extra: Partial<MigrateOptions> = {}) =>
	runPlan(
		planMigration,
		optionsFor("migrate", { source: "tailwind", ...extra }),
		cliContext(root, { stdio: out }),
	);

describe("migrate finds a Tailwind entry wherever build would find an entry", () => {
	it.each([
		"src/app/globals.css",
		"resources/css/app.css",
		"app/app.css",
		"src/globals.css",
		"web/styles/main.css",
	])("%s", async (entry) => {
		write(root, entry, TAILWIND);
		await migrate();
		expect(out.said()).toContain(`Migrated ${entry}`);
	});

	it("passes over a Rainbow Index entry on the way to the Tailwind one", async () => {
		write(root, "src/index.css", THEME);
		write(root, "app/globals.css", TAILWIND);
		await migrate();
		expect(out.said()).toContain("Migrated app/globals.css");
	});

	it("stops with RI-1605 on a --css file that does not exist", async () => {
		await expect(migrate({ cssFile: "nope.css" })).rejects.toThrow(
			throwsDiagnostic("RI-1605", "CSS input file not found"),
		);
		expect(existsSync(join(root, "migration-report.md"))).toBe(false);
	});
});
