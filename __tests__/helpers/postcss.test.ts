import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_COLOR } from "./fixture-css.js";
import { runPostcss, runPostcssFile } from "./postcss.js";
import { ACTIVATE, testProject } from "./test-project.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";

describe("runPostcss", () => {
	// A source file, so the scan finds one, and a stylesheet the entry imports.
	const cwd = testProject({
		"index.html": '<div class="px-4"></div>\n',
		"src/tokens.css": BRAND_COLOR,
	});

	it("compiles a stylesheet and reads back its CSS", async () => {
		const { css, warnings, codes } = await runPostcss(`${ACTIVATE}.a {\n\t@apply px-4;\n}\n`, {
			cwd,
		});
		expect(css).toContain("padding-inline:");
		expect(warnings).toEqual([]);
		expect(codes).toEqual([]);
	});

	it("reads each warning as its text, its code and where PostCSS placed it", async () => {
		const { warnings, codes, diagnostics } = await runPostcss(`${ACTIVATE}@slot;\n`, { cwd });
		expect(codes).toEqual(["RI-1037"]);
		expect(diagnostics).toEqual([{ code: "RI-1037", message: warnings[0], line: 2, column: 1 }]);
	});

	it("names the file it compiles relative to cwd, and lists what the run read", async () => {
		const { css, dependencies } = await runPostcss(
			'@import "./tokens.css";\n.card {\n\t@apply bg-brand-500;\n}\n',
			{ cwd, from: "src/styles.css" },
		);
		expect(css).toContain("--color-brand-500");
		expect(dependencies).toContain(join(cwd, "src/tokens.css"));
	});

	it("rejects with the plugin's own error for an option it refuses", async () => {
		await expect(runPostcss(ACTIVATE, { cwd: "relative/dir" })).rejects.toThrow(
			throwsDiagnostic("RI-0002"),
		);
	});
});

describe("runPostcssFile", () => {
	it("reads the file off disk and names it, as a bundler hands it over", async () => {
		const cwd = testProject({
			"src/styles.css": '@import "./tokens.css";\n.card {\n\t@apply bg-brand-500;\n}\n',
			"src/tokens.css": BRAND_COLOR,
		});
		const { css, dependencies } = await runPostcssFile(cwd, "src/styles.css");
		expect(css).toContain("--color-brand-500");
		expect(dependencies).toContain(join(cwd, "src/tokens.css"));
	});
});
