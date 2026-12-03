/**
 * What a bare `rainbowindex` run finds on its own: the stylesheet entry, by the
 * candidate paths (project/css-entry.ts) the lookup probes in order, and the
 * sources, by the scanner's default patterns (scanner/source-files.ts). Which
 * files the default patterns read is held in __tests__/scanner/sources.test.ts.
 */

import { describe, expect, it } from "vitest";
import { buildCSS } from "../../src/cli/build.js";
import { cliContext } from "../../src/cli/context.js";
import { CSS_ENTRY_CANDIDATES } from "../../src/project/css-entry.js";
import { entryOnDisk } from "../helpers/entry-lookup.js";
import { DISCARD } from "../../src/report.js";
import { parsed } from "../helpers/cli.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";

/** A stylesheet that is an entry by holding a directive, and nothing that names another file. */
const ENTRY = '@source inline("flex");\n';

describe("the entry candidates", () => {
	it.each(CSS_ENTRY_CANDIDATES)("finds %s when it is the project's only stylesheet", (path) => {
		const root = testProject({ [path]: ENTRY });
		expect(entryOnDisk(root, DISCARD)).toBe(`${root}/${path}`);
	});

	it.each(
		CSS_ENTRY_CANDIDATES.slice(1).map((later, i) => [CSS_ENTRY_CANDIDATES[i], later] as const),
	)("prefers %s to %s, as listed", (earlier, later) => {
		const root = testProject({ [earlier]: ENTRY, [later]: ENTRY });
		expect(entryOnDisk(root, DISCARD)).toBe(`${root}/${earlier}`);
	});
});

describe("a bare run", () => {
	it("builds the entry it finds against the classes the default patterns scan", async () => {
		const root = testProject({
			"src/App.tsx": `<div className="hidden bg-theme-500"></div>`,
			"src/styles.css": ACTIVATE,
		});
		// A command line that names no command is `build`, with the options the
		// parser hands it. (One with no arguments at all asks for help.)
		const invocation = parsed(["-o", "dist/styles.css"]);
		if (invocation.command !== "build") throw new Error(`a bare run is ${invocation.command}`);
		const { css, cssFile } = await buildCSS(invocation.options, cliContext(root));
		expect(cssFile).toBe(`${root}/src/styles.css`);
		expect(css).toContain(".hidden");
		expect(css).toContain(".bg-theme-500");
	});
});
