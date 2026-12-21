/**
 * `migrate` finds a Tailwind entry wherever `build` would find an entry.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { throwsDiagnostic } from "../../helpers/kit/diagnostics.js";
import { write } from "../../helpers/fs/test-project.js";
import { projectSuite, TAILWIND, ZEBRA_THEME } from "./surfaces.js";

const { root, out, command } = projectSuite();

/** `migrate tailwind` in the project, with `flags` after it. */
const migrate = (...flags: string[]) => command(["migrate", "tailwind", ...flags]);

describe("migrate finds a Tailwind entry wherever build would find an entry", () => {
	it.each([
		"src/app/globals.css",
		"resources/css/app.css",
		"app/app.css",
		"src/globals.css",
		"web/styles/main.css",
	])("%s", async (entry) => {
		write(root(), entry, TAILWIND);
		await migrate();
		expect(out.said()).toContain(`Migrated ${entry}`);
	});

	it("passes over a Rainbow Index entry on the way to the Tailwind one", async () => {
		write(root(), "src/index.css", ZEBRA_THEME);
		write(root(), "app/globals.css", TAILWIND);
		await migrate();
		expect(out.said()).toContain("Migrated app/globals.css");
	});

	it("stops with RI-1605 on a --css file that does not exist", async () => {
		await expect(migrate("--css", "nope.css")).rejects.toThrow(
			throwsDiagnostic("RI-1605", "CSS input file not found"),
		);
		expect(existsSync(join(root(), "migration-report.md"))).toBe(false);
	});
});
