import { join } from "node:path";
import type { AcceptedPlugin } from "postcss";
import { describe, expect, it } from "vitest";
import { BRAND_COLOR } from "../fixtures/fixture-css.js";
import { postcssSession, runPostcss, runPostcssFile } from "./postcss.js";
import { entry, testProject } from "../fs/test-project.js";
import { throwsDiagnostic } from "../kit/diagnostics.js";

describe("runPostcss", () => {
	// A source file, so the scan finds one, and a stylesheet the entry imports.
	const cwd = testProject({
		"index.html": '<div class="px-4"></div>\n',
		"src/tokens.css": BRAND_COLOR,
	});

	it("compiles a stylesheet and reads back its CSS", async () => {
		const { css, warnings, codes } = await runPostcss(entry(".a {\n\t@apply px-4;\n}\n"), {
			cwd,
		});
		expect(css).toContain("padding-inline:");
		expect(warnings).toEqual([]);
		expect(codes).toEqual([]);
	});

	it("reads each warning as its text, its code and where PostCSS placed it", async () => {
		const { warnings, codes, diagnostics } = await runPostcss(entry("@slot;\n"), { cwd });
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
		await expect(runPostcss(entry(), { cwd: "/tmp/no\0pe" })).rejects.toThrow(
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

describe("postcssSession", () => {
	it("runs one processor as often as asked, each run read as runPostcss reads one", async () => {
		const cwd = testProject({ "src/tokens.css": BRAND_COLOR });
		const run = postcssSession({ cwd, sources: [] }, { from: "src/styles.css" });
		const css = '@import "./tokens.css";\n.card {\n\t@apply bg-brand-500;\n}\n';
		const first = await run(css);
		expect(first.css).toContain("--color-brand-500");
		expect(first.dependencies).toContain(join(cwd, "src/tokens.css"));
		const again = await run(css);
		expect(again.css).toBe(first.css);
		expect(again.codes).toEqual(first.codes);
	});

	it("takes the PostCSS plugins given, and names a relative file under `cwd`", async () => {
		const cwd = testProject();
		const files: (string | undefined)[] = [];
		const seen: AcceptedPlugin = {
			postcssPlugin: "seen",
			Once(_root, { result }) {
				files.push(result.opts.from);
			},
		};
		const run = postcssSession([seen], { cwd });
		const { css, codes } = await run(".a { color: red; }", "a.css");
		expect(css).toBe(".a { color: red; }");
		expect(codes).toEqual([]);
		expect(files).toEqual([join(cwd, "a.css")]);
	});
});
