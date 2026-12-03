/**
 * `rainbowindex migrate tailwind` (src/cli/migrate.ts) on a source file it
 * cannot read: said as the scanner says one, and not counted among the files
 * the report says it checked. The translation is __tests__/migrate's, and what
 * the built CLI writes is artifacts/cli-migrate.test.ts's.
 */

import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cliContext } from "../../src/cli/context.js";
import { parsed } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { installedEngine } from "../helpers/package-layout.js";
import { readRepoFile } from "../helpers/repo.js";
import { read, testProject } from "../helpers/test-project.js";
import { tailwindApp } from "./cli-kit.js";

const out = captureTerminal();

/** A Tailwind app with the engine installed, so the migrated entry's preset resolves. */
const TAILWIND = tailwindApp(undefined, {
	"src/App.tsx": '<div className="not-a-class-of-any-theme" />',
	"src/Secret.tsx": '<div className="grid" />',
	...installedEngine({
		"index.css": readRepoFile("src/styles/index.css"),
		"tailwind.css": readRepoFile("src/styles/tailwind.css"),
	}),
});

describe("a source file migrate cannot read", () => {
	it("is said with RI-1403, and left out of what the report counts", async () => {
		const root = testProject(TAILWIND, { perTest: true });
		chmodSync(join(root, "src/Secret.tsx"), 0o000);

		await parsed(["migrate", "tailwind", "src/**/*.tsx"]).runWith(cliContext(root, { stdio: out }));

		expect(out.printedCodes()).toEqual(["RI-1403"]);
		expect(read(root, "migration-report.md")).toMatch(/across 1 file\b/);
	});
});
