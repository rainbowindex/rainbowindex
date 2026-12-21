/**
 * A file's content replaced in two steps (src/atomic-file.ts): its new text
 * staged in a temp file beside it, then renamed over it — or discarded, and the
 * file left as it was. What the CLI makes of a write is cli-atomic-write's.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commitStaged, discardStaged, stageFile } from "../../src/atomic-file.js";
import { read, testProject } from "../helpers/fs/test-project.js";

describe("stageFile", () => {
	it("leaves the file as it was until the staged text is committed", async () => {
		const root = testProject({ "a.css": "old\n" });
		const staged = await stageFile(join(root, "a.css"), "new\n");
		expect(read(root, "a.css")).toBe("old\n");
		expect(readdirSync(root)).toHaveLength(2);

		await commitStaged(staged);
		expect(read(root, "a.css")).toBe("new\n");
		expect(readdirSync(root)).toEqual(["a.css"]);
	});

	it("takes its temp file with it when discarded, or when the write fails", async () => {
		const root = testProject({ "a.css": "old\n" });
		await discardStaged(await stageFile(join(root, "a.css"), "new\n"));
		expect(readdirSync(root)).toEqual(["a.css"]);
		expect(read(root, "a.css")).toBe("old\n");

		await expect(stageFile(join(root, "missing/b.css"), "x")).rejects.toThrow(/ENOENT/);
		expect(readdirSync(root)).toEqual(["a.css"]);
	});

	it("takes its temp file with it when the rename fails", async () => {
		const root = testProject({ "folder/kept.css": "x" });
		// A folder in the way: the rename over it is refused.
		const staged = await stageFile(join(root, "folder"), "new\n");
		await expect(commitStaged(staged)).rejects.toThrow(/EISDIR|ENOTEMPTY|EEXIST|EPERM/);
		expect(readdirSync(root)).toEqual(["folder"]);
	});
});
