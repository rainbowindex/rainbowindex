/**
 * The build scripts' shared library (scripts/lib/), held to what every
 * generator and build step stands on: `emit`, which writes a generator's files
 * or, in check mode, names the stale ones and fails the process; and `isMain`,
 * which tells a script it was run rather than imported. What each generator
 * writes is generated.test.ts'.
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
import { emit } from "../../scripts/lib/generated.mjs";
import { captureConsole } from "../helpers/console.js";
import { repoPath } from "../helpers/repo.js";
import { testProject } from "../helpers/test-project.js";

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
		expect(emit(body, { check: false }).changed).toEqual([file]);
		utimesSync(file, new Date(0), new Date(0));
		expect(emit(body, { check: false }).changed).toEqual([]);
		expect(statSync(file).mtimeMs).toBe(0);
		emit(new Map([[file, "export const value = 2;\n"]]), { check: false });
		expect(readFileSync(file, "utf8")).toBe("export const value = 2;\n");
	});

	it("compares a body that opens with a byte order mark as it is", () => {
		const file = join(testProject(), "index.js");
		emit(new Map([[file, "\uFEFFexport {};"]]), { check: false });
		expect(readFileSync(file, "utf8")).toBe("\uFEFFexport {};");
		expect(emit(new Map([[file, "\uFEFFexport {};"]]), { check: false }).changed).toEqual([]);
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
		expect(emit(files, { check: true }).changed).toEqual([stale, missing]);
		expect(readFileSync(stale, "utf8")).toBe("old\n");
		expect(existsSync(missing)).toBe(false);
		expect(output.errors).toHaveLength(2);
		expect(process.exitCode).toBe(1);
	});

	it("removes from a folder it owns what it no longer writes, and keeps folders and dot entries", () => {
		// SMB keeps a deleted open file as `.smbdelete…`, and refuses to remove a
		// folder that still holds one; a desktop leaves `.DS_Store`.
		const directory = testProject({
			"index.js": "current",
			"removed/old.js": "obsolete",
			".smbdelete-held": "held open by SMB",
			"pages/.DS_Store": "",
		});
		const current = join(directory, "index.js");
		const files = new Map([[current, "current"]]);
		const stray = [join(directory, "removed/old.js")];
		expect(emit(files, { check: false, owned: [directory] })).toEqual({ changed: [], stray });
		expect(existsSync(current)).toBe(true);
		expect(existsSync(stray[0])).toBe(false);
		expect(existsSync(join(directory, ".smbdelete-held"))).toBe(true);
		expect(existsSync(join(directory, "pages/.DS_Store"))).toBe(true);
		expect(existsSync(join(directory, "removed"))).toBe(true);
		expect(emit(files, { check: false, owned: [join(directory, "missing")] }).stray).toEqual([]);
	});

	it("in check mode over a folder it owns, removes nothing, names what it would, and fails the process", () => {
		const directory = testProject({ "index.js": "current", "old.js": "obsolete" });
		const files = new Map([[join(directory, "index.js"), "current"]]);
		const stray = [join(directory, "old.js")];
		expect(emit(files, { check: true, owned: [directory] })).toEqual({ changed: [], stray });
		expect(existsSync(stray[0])).toBe(true);
		expect(output.errors).toHaveLength(1);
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
