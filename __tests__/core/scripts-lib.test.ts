/**
 * The build scripts' shared library (scripts/lib/), held to what every
 * generator and build step stands on: `emit`, which writes a generator's files
 * or, in check mode, names the stale ones and fails the process; `isMain`,
 * which tells a script it was run rather than imported; `proseLines`, which
 * tells a page's prose from its fenced code, and `sectionOf` and `tableRows`,
 * which read a section and a table through it; `unsilenceableCodes`, which reads
 * the diagnostics reference's list of codes no comment reaches;
 * `sourceOfSpecifier`, the one rule for which source file a relative `.js`
 * specifier names; and `entryExports`, which reads the names a module publishes.
 * What each generator writes is generated.test.ts'.
 */

import { spawnSync } from "node:child_process";
import {
	existsSync,
	readFileSync,
	statSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { unsilenceableCodes } from "../../scripts/lib/diagnostics-reference.mjs";
import { proseLines, sectionOf, tableRows } from "../../scripts/lib/docs.mjs";
import { entryExports } from "../../scripts/lib/exports.mjs";
import { emit } from "../../scripts/lib/generated.mjs";
import { sourceOfSpecifier } from "../../scripts/lib/repo.mjs";
import { captureConsole } from "../helpers/kit/console.js";
import { repoPath } from "../helpers/checkout/repo.js";
import { testProject } from "../helpers/fs/test-project.js";

describe("emit", () => {
	// What it prints, read as every suite reads a console line.
	const output = captureConsole();

	afterEach(() => {
		// A check that fails sets the exit code, which would fail this run too.
		process.exitCode = undefined;
	});

	it("writes a file whose body changed, and leaves an unchanged one untouched", () => {
		const file = join(testProject(), "components/button.js");
		const body = new Map([[file, "export const value = 1;\n"]]);
		expect(emit(body, { check: false })).toEqual([file]);
		utimesSync(file, new Date(0), new Date(0));
		expect(emit(body, { check: false })).toEqual([]);
		expect(statSync(file).mtimeMs).toBe(0);
		emit(new Map([[file, "export const value = 2;\n"]]), { check: false });
		expect(readFileSync(file, "utf8")).toBe("export const value = 2;\n");
	});

	it("compares a body that opens with a byte order mark as it is", () => {
		const file = join(testProject(), "index.js");
		emit(new Map([[file, "\uFEFFexport {};"]]), { check: false });
		expect(readFileSync(file, "utf8")).toBe("\uFEFFexport {};");
		expect(emit(new Map([[file, "\uFEFFexport {};"]]), { check: false })).toEqual([]);
	});

	it("in check mode writes nothing, names every stale file, and fails the process", () => {
		const directory = testProject();
		const current = join(directory, "current.ts");
		const stale = join(directory, "stale.ts");
		const missing = join(directory, "missing.ts");
		writeFileSync(current, "current\n");
		writeFileSync(stale, "old\n");
		const files = new Map([
			[current, "current\n"],
			[stale, "new\n"],
			[missing, "new\n"],
		]);
		expect(emit(files, { check: true })).toEqual([stale, missing]);
		expect(readFileSync(stale, "utf8")).toBe("old\n");
		expect(existsSync(missing)).toBe(false);
		expect(output.errors).toHaveLength(2);
		expect(process.exitCode).toBe(1);
	});
});

describe("isMain", () => {
	it("knows the script it runs in when node starts it through a symlink", () => {
		// Node runs a script from its real path, so through a link `argv[1]` and
		// `import.meta.url` spell the same file two ways. A comparison of the two
		// spellings made `--check` through a linked checkout exit 0 having checked
		// nothing.
		const directory = testProject();
		const script = join(directory, "script.mjs");
		writeFileSync(
			script,
			[
				`import { isMain } from ${JSON.stringify(pathToFileURL(repoPath("scripts/lib/repo.mjs")).href)};`,
				"console.log(String(isMain(import.meta.url)));",
				"",
			].join("\n"),
		);
		const link = join(directory, "link.mjs");
		symlinkSync(script, link);
		const run = (path: string) => spawnSync(process.execPath, [path], { encoding: "utf8" });
		expect(run(script).stdout.trim()).toBe("true");
		expect(run(link).stdout.trim()).toBe("true");
	});
});

describe("proseLines", () => {
	const prose = (lines: string[]) => [...proseLines(lines.join("\n"))].map(({ number }) => number);

	it("skips a fence indented by up to three spaces, its own lines included", () => {
		expect(prose(["a", "   ```css", "# code", "   ```", "b"])).toEqual([1, 5]);
	});

	it("reads a run indented by four spaces as prose, not a fence", () => {
		expect(prose(["    ```", "# heading"])).toEqual([1, 2]);
	});

	it("closes a fence only on a run of its own character, as long, with nothing after it", () => {
		expect(prose(["~~~~", "```", "~~~", "~~~~ x", "~~~~~", "after"])).toEqual([6]);
	});

	it("opens no fence on a backtick run whose info string holds a backtick", () => {
		expect(prose(["``` a`b", "prose"])).toEqual([1, 2]);
	});
});

describe("sectionOf", () => {
	const page = [
		"# Page",
		"## One",
		"a",
		"```md",
		"## not a heading",
		"```",
		"b",
		"## Two",
		"c",
	].join("\n");

	it("reads to the next `##` heading, a `##` line inside a fence read as code", () => {
		expect(sectionOf(page, "One")).toBe(["a", "```md", "## not a heading", "```", "b"].join("\n"));
		expect(sectionOf(page, "Two")).toBe("c");
	});

	it("throws on a heading the page lacks, or has only inside a fence", () => {
		expect(() => sectionOf(page, "Three")).toThrow('no "## Three" section');
		expect(() => sectionOf(page, "not a heading")).toThrow('no "## not a heading" section');
	});
});

describe("tableRows", () => {
	it("reads each body row's cells, trimmed, a `\\|` staying in its cell", () => {
		const page = [
			"| Name | Says |",
			"| --- | --- |",
			"| `a` | one |",
			"| b | x \\| y |",
			"",
			"| c | another table's |",
		].join("\n");
		expect(tableRows(page, "| Name |")).toEqual([
			["`a`", "one"],
			["b", "x \\| y"],
		]);
	});

	it("ends a table where a fence cuts it", () => {
		const page = ["| Name |", "| --- |", "| a |", "```", "x", "```", "| b |"].join("\n");
		expect(tableRows(page, "| Name |")).toEqual([["a"]]);
	});

	it("throws on a table the page lacks", () => {
		expect(() => tableRows("| Other |\n| --- |", "| Name |")).toThrow(
			'no table whose header starts "| Name |"',
		);
	});
});

describe("unsilenceableCodes", () => {
	const reference = (list: string[]) =>
		[
			"## 10xx · Core",
			"",
			"| `RI-1009` | Said by a command. | - |",
			"| `RI-1404` | A scanner warning. | - |",
			"| `RI-1602` | Said by a plugin. | - |",
			"",
			...list,
			"",
			"`RI-1404` again, after the list.",
		].join("\n");

	it("reads the bullets after the lead, less a code they name for one case only", () => {
		const markdown = reference([
			"Comments don't reach these either:",
			"",
			"- **Said outside.** `RI-1602`, and `RI-1009`.",
			"- **The lookup's.** The `RI-1404` for a candidate that can't be read.",
		]);
		expect(unsilenceableCodes(markdown)).toEqual(["RI-1602", "RI-1009"]);
	});

	it("throws on a missing list, and on a code no row emits", () => {
		expect(() => unsilenceableCodes(reference([]))).toThrow(/no "Comments don't reach/);
		expect(() =>
			unsilenceableCodes(reference(["Comments don't reach these either:", "", "- `RI-1999`."])),
		).toThrow(/no row emits it/);
	});
});

describe("sourceOfSpecifier", () => {
	const from = "/repo/src/a/b.ts";
	const sourceOf = (specifier: string, present: string[]) =>
		sourceOfSpecifier(from, specifier, (path: string) => present.includes(path));

	it("names the .ts source of a relative .js specifier, then the .tsx one", () => {
		expect(sourceOf("./c.js", ["/repo/src/a/c.ts", "/repo/src/a/c.tsx"])).toBe("/repo/src/a/c.ts");
		expect(sourceOf("../c.js", ["/repo/src/c.tsx"])).toBe("/repo/src/c.tsx");
	});

	it("keeps the path as written when no source stands behind it", () => {
		expect(sourceOf("./c.js", [])).toBe("/repo/src/a/c.js");
		expect(sourceOf("./c.mjs", ["/repo/src/a/c.mts"])).toBe("/repo/src/a/c.mjs");
	});

	it("names nothing for a bare specifier", () => {
		expect(sourceOf("vitest", [])).toBeNull();
		expect(sourceOf("node:fs", [])).toBeNull();
	});
});

describe("entryExports", () => {
	const files = {
		"plugin.ts": "export default 1;\nexport const named = 1;\n",
		"star.ts": 'export * from "./plugin.ts";\n',
		"from.ts": 'export { default } from "./plugin.ts";\n',
		"renamed.ts": "const x = 1;\nexport { x as default };\n",
		"both.ts": 'export * from "./plugin.ts";\nexport { default } from "./plugin.ts";\n',
	};
	const values = (file: string) => entryExports(join(testProject(files), file)).values.sort();

	it("reads a default written as `export { … as default }` or `export { default } from`", () => {
		expect(values("renamed.ts")).toEqual(["default"]);
		expect(values("from.ts")).toEqual(["default"]);
		expect(values("both.ts")).toEqual(["default", "named"]);
	});

	it("reads the names a destructuring export binds", () => {
		const file = join(
			testProject({ "module.ts": "export const [a, { b }, , c] = d;\n" }),
			"module.ts",
		);
		expect(entryExports(file).values).toEqual(["a", "b", "c"]);
	});

	it("takes no default through `export *`, which does not carry one", () => {
		expect(values("star.ts")).toEqual(["named"]);
	});

	it("names the file when an export is a form it does not read", () => {
		for (const statement of [
			"export = x;",
			"export namespace N {}",
			"export import b = a.b;",
			'export * from "a-package";',
		]) {
			const file = join(testProject({ "module.ts": `${statement}\n` }), "module.ts");
			expect(() => entryExports(file), statement).toThrow(
				`${file}: \`${statement}\` is an export this does not read`,
			);
		}
	});
});
