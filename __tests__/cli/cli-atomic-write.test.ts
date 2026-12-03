/**
 * `writeFileAtomic` (src/cli/atomic-write.ts): how every command that writes
 * a file replaces it — whole, through a file of its own renamed over the old
 * one, and through a link to the file the link names.
 */

import { lstatSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeFileAtomic } from "../../src/cli/atomic-write.js";
import { read, testProject } from "../helpers/test-project.js";

describe("writeFileAtomic", () => {
	it("replaces the target file", async () => {
		const root = testProject({ "out.css": "old\n" });
		await writeFileAtomic(join(root, "out.css"), "new\n");
		expect(read(root, "out.css")).toBe("new\n");
	});

	// A monorepo app often links its stylesheet to a shared theme package. A
	// rename over the link replaced it with a file of its own, so the shared
	// theme never saw the change and the app stopped following it.
	it("writes through a symlink to the file it points at, and keeps the link", async () => {
		const root = testProject({ "shared/theme.css": "old\n" });
		mkdirSync(join(root, "app"));
		symlinkSync("../shared/theme.css", join(root, "app/index.css"));

		await writeFileAtomic(join(root, "app/index.css"), "new\n");

		expect(lstatSync(join(root, "app/index.css")).isSymbolicLink()).toBe(true);
		expect(read(root, "shared/theme.css")).toBe("new\n");
		expect(readdirSync(join(root, "app"))).toEqual(["index.css"]);
	});

	it("rethrows when the temp file cannot be written", async () => {
		const root = testProject();
		await expect(writeFileAtomic(join(root, "missing/out.css"), "x")).rejects.toThrow(/ENOENT/);
	});
});
