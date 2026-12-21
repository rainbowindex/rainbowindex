/**
 * `rainbowindex generate-types` (src/cli/generate-types.ts): the declaration
 * file it writes for the project's theme, and how it treats a file of the same
 * name it did not write. The class names it lists come from the enumeration
 * (__tests__/utilities/enumerate.test.ts); that the built CLI writes the file
 * is artifacts/cli-commands.test.ts's.
 */

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { planTypes } from "../../src/cli/generate-types.js";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../../src/directives/extract.js";
import { captureCommands } from "../helpers/engine/cli.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";
import { entry, read, testProject } from "../helpers/fs/test-project.js";

const THEME = entry(
	`@color { brand: oklch(0.7 0.2 250); }\n@text { lg: 1.25rem, 1.4; }\n@weight { bold: 700; }\n@utility card { padding: 1rem; }\n@utility tab-* { tab-size: var(--value); }\n`,
);

const FILE = "rainbowindex-env.d.ts";

const cli = captureCommands();

/** Run `rainbowindex generate-types <argv>` in `root`, as the command line runs it. */
const generate = (root: string, ...argv: string[]) => cli.run(root, ["generate-types", ...argv]);

describe("generateTypes", () => {
	it("writes the declaration file for the resolved theme", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root, "--css", "src/app.css");

		const types = read(root, FILE);
		expect(types).toMatch(/^\/\/ rainbowindex-env\.d\.ts \(auto-generated/);
		expect(types).toContain('"brand"');
		expect(types).toContain('type TextSize = "lg";');
		expect(types).toContain('type WeightName = "bold";');
		expect(types).toContain('"card"');
		expect(types).toContain(`| \`\${SpacingRoot}-\${SpacingToken}\``);
		expect(types).toContain(`| \`\${NumericRoot}-\${number}\``);
		expect(types).toContain(`| \`tab-\${string}\``);
		expect(types).toContain("| (string & {});");
		expect(cli.logs).toContain(`[rainbowindex] Wrote: ${FILE}`);
	});

	it("drops the escape hatch under --strict and rewrites its own output", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root, "--css", "src/app.css");
		await generate(root, "--css", "src/app.css", "--strict");

		const types = read(root, FILE);
		expect(types).not.toContain("(string & {})");
		expect(types).toContain('type Variant =\n  | "hover"');
	});

	/**
	 * One answer to "what is a name", the directives'. This file used to hold
	 * names to `/^[a-zA-Z0-9_-]+$/`, so a theme the engine compiles — `café`
	 * names a token in every directive — was typed as `never` and reported
	 * RI-1014, and under `--strict`, where `RainbowClass` has no `(string & {})`
	 * escape, `ri("café-lg")` failed to typecheck for a class the engine emits.
	 * Every name the generator writes lands inside a literal, so quoting is the
	 * whole of what it has to be safe for.
	 */
	it("types a non-ASCII name, in every position it writes one", async () => {
		const root = testProject({
			"src/app.css": entry(
				"@color { café: 0.18 330; }\n@text { ふわっ: 1rem; }\n@weight { café: 650; }\n@breakpoint { café: 40rem; }\n@utility café-* { color: red; }\n",
			),
		});
		const plan = await planTypes({ cssFile: "src/app.css", strict: true }, cli.contextIn(root));
		expect(plan.notes).toEqual([]);
		await generate(root, "--css", "src/app.css", "--strict");

		const types = read(root, FILE);
		expect(types).toContain('type TextSize = "ふわっ";');
		expect(types).toContain('type WeightName = "café";');
		expect(types).toContain('"café"');
		expect(types).toContain('"bg-café-500"');
		expect(types).toContain(`| \`café-\${string}\``);
	});

	it("emits `never` unions for a theme with no tokens", async () => {
		const root = testProject();
		await generate(root);
		const types = read(root, FILE);
		expect(types).toContain("type TextSize = never;");
		expect(types).toContain("type WeightName = never;");
	});

	it("rejects a CSS file over the size limit, as build does", async () => {
		const root = testProject({ "big.css": "b".repeat(MAX_DIRECTIVE_INPUT_SIZE + 1) });
		await expect(generate(root, "--css", "big.css")).rejects.toThrow(
			throwsDiagnostic("RI-1019", "exceeds 5 MB limit"),
		);
		expect(existsSync(join(root, FILE))).toBe(false);
	});
});

// That a file of a person's where this one goes is kept as `.bak`, and a
// backup already there stops the run, is cli-contracts.test.ts's, for every
// file a command generates.
describe("a file it cannot write", () => {
	it("stops the command when it cannot be written", async () => {
		const root = testProject();
		mkdirSync(join(root, FILE), { recursive: true });
		// The directory makes existsSync true, so the read below it must fail too:
		// a folder in the way is the project's to fix, so it is a stop, with what
		// the system said, and not a crash.
		await expect(generate(root)).rejects.toThrow(
			throwsDiagnostic("RI-1627", /EISDIR|illegal operation/),
		);
	});
});
