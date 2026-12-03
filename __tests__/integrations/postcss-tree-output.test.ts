/**
 * What the PostCSS plugin writes into the tree it was handed, and where it says
 * a problem it found there stands: a rule an `@apply` adds beside its own, and
 * the position of a diagnostic about a node. The applying imports it inlines are
 * postcss-decide.test.ts's, which reads the tree they leave.
 */

import { describe, expect, it } from "vitest";
import { runPostcss } from "../helpers/postcss.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";

/** A project with a source file, so the scan finds one and says nothing. */
const SOURCES = { "index.html": '<div class="px-4"></div>\n' };

describe("@apply of a child-selector utility in a rule with a selector list", () => {
	const cwd = testProject(SOURCES);

	it("fills the child selector with each branch of the list", async () => {
		const { css, warnings } = await runPostcss(`${ACTIVATE}.a, .b {\n\t@apply space-x-4;\n}\n`, {
			cwd,
		});
		expect(warnings).toEqual([]);
		expect(css).toContain(":where(.a > :not(:last-child)), :where(.b > :not(:last-child))");
		// One `:where()` around the whole list matched `.a` itself.
		expect(css).not.toContain(":where(.a, .b > :not(:last-child))");
	});
});

describe("a diagnostic about a node of the tree", () => {
	const cwd = testProject(SOURCES);

	it("is reported at the node", async () => {
		const { diagnostics } = await runPostcss(`${ACTIVATE}.a {\n\tcolor: red;\n}\n@slot;\n`, {
			cwd,
		});
		expect(diagnostics).toEqual([expect.objectContaining({ code: "RI-1037", line: 5, column: 1 })]);
	});
});
