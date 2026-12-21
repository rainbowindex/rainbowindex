/**
 * What a bare `rainbowindex` run finds on its own: the stylesheet entry, by the
 * project's entry lookup, and the sources, by the scanner's default patterns
 * (scanner/source-files.ts), built together as `build` with no `--css` and no
 * glob.
 */

import { describe, expect, it } from "vitest";
import { buildCSS } from "../../src/cli/build.js";
import { captureCommands, optionsFor } from "../helpers/engine/cli.js";
import { expectRules } from "../helpers/engine/compiled-css.js";
import { entry, testProject } from "../helpers/fs/test-project.js";

const cli = captureCommands();

describe("a bare run", () => {
	it("builds the entry it finds against the classes the default patterns scan", async () => {
		const root = testProject({
			"src/App.tsx": `<div className="hidden bg-theme-500"></div>`,
			"src/styles.css": entry(),
		});
		// A command line that names no command is `build`, with the parser's
		// defaults (cli-args.test.ts): no `--css`, and no glob.
		const { css, cssFile } = await buildCSS(optionsFor("build"), cli.contextIn(root));
		expect(cssFile).toBe(`${root}/src/styles.css`);
		expectRules(css, ["hidden", "bg-theme-500"]);
	});
});
