/**
 * `rainbowindex generate-snapshot` (src/cli/generate-snapshot.ts): a module
 * that publishes the project's theme for `ri()` and exports an `ri` bound to
 * it. The snapshot's own shape is the merge suites' (__tests__/merge); the
 * header's paths on a `\` platform are cli-windows-paths.test.ts's.
 */

import { statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cliContext } from "../../src/cli/context.js";
import { createThemeSnapshot } from "../../src/engine/theme-snapshot.js";
import { hydrateSnapshot } from "../../src/merge/snapshot.js";
import { parsed } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { entry, read, testProject } from "../helpers/test-project.js";
import { themeOf } from "../helpers/theme.js";

const THEME = entry(
	`@text { lg: 1.125rem, 1.5; }\n${BRAND_COLOR}@font { display: "Satoshi"; }\n@utility card { border-radius: 4px; }\n`,
);

const MODULE = "rainbowindex-snapshot.ts";

const out = captureTerminal();

/** Run what `argv` parses to in `root`, as the command line runs it, printing into `out`. */
const run = (root: string, argv: string[]) =>
	parsed(argv).runWith(cliContext(root, { stdio: out }));

/** Run `rainbowindex generate-snapshot --css src/app.css <argv>` in `root`. */
const generate = (root: string, ...argv: string[]) =>
	run(root, ["generate-snapshot", "--css", "src/app.css", ...argv]);

describe("generateSnapshot", () => {
	it("writes a module that publishes the theme and exports a bound ri", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root);

		const module = read(root, MODULE);
		expect(module).toContain('from "rainbowindex"');
		expect(module).toContain("publishSnapshot(snapshot);");
		expect(module).toContain("export const ri = createRi(snapshot);");
		// The project's own tokens, which is the whole point.
		expect(module).toContain('"lg"');
		expect(module).toContain('"brand"');
		expect(module).toContain('"display"');
		expect(module).toContain('"card"');
		expect(module).toContain("src/app.css");
		expect(out.said()).toContain(MODULE);
	});

	it("hydrates back to the theme the compiler would have published", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root);

		// Pull the literal back out of the generated module and hydrate it: the
		// result must equal a snapshot built directly from the same CSS.
		const module = read(root, MODULE);
		const start = module.indexOf("hydrateSnapshot(") + "hydrateSnapshot(".length;
		// The literal is tab-indented by JSON.stringify, so its own closing brace
		// is the only one at column 0 — `\n});` cannot appear inside it.
		const json = module.slice(start, module.indexOf("\n});", start) + 2);
		expect(hydrateSnapshot(JSON.parse(json))).toEqual(createThemeSnapshot(themeOf(THEME)));
	});

	it("writes nothing at all for an unchanged theme, as its header promises", async () => {
		// Rewritten every run, the file changed on disk — a watcher rebuilt for
		// it, and a formatter or a commit hook saw it touched — with nothing new.
		const root = testProject({ "src/app.css": THEME });
		await generate(root);
		const first = read(root, MODULE);
		const before = statSync(join(root, MODULE));
		out.clear();
		await generate(root);
		const after = statSync(join(root, MODULE));
		expect(read(root, MODULE)).toBe(first);
		expect(after.ino).toBe(before.ino);
		expect(after.mtimeMs).toBe(before.mtimeMs);
		expect(out.logs).toEqual([`[rainbowindex] Up to date: ${MODULE}`]);
	});

	// That a dry run writes nothing is cli-contracts.test.ts's.
	it("says, on a dry run, the one file it would write and nothing else", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root, "--dry-run");
		expect(out.logs).toEqual([`[rainbowindex] Would write: ${MODULE}`]);
	});

	it("honors -o and points its own import hint at that path", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root, "-o", "src/theme.ts");
		expect(read(root, "src/theme.ts")).toContain('import "./src/theme";');
	});

	it("spells its import hint as the help does, with no extension", async () => {
		const root = testProject({ "src/app.css": THEME });
		await generate(root);
		expect(read(root, MODULE)).toContain('import "./rainbowindex-snapshot";');
	});

	it("writes an empty-but-valid module when no CSS entry is found", async () => {
		const root = testProject();
		await run(root, ["generate-snapshot"]);
		const module = read(root, MODULE);
		expect(module).toContain("no CSS entry found");
		expect(module).toContain("publishSnapshot(snapshot);");
	});
});
