/**
 * `writeFileAtomic` (src/cli/atomic-write.ts): how every command that writes
 * a file replaces it — whole, through a file of its own renamed over the old
 * one, through a link to the file the link names, and with its folders made.
 * A plan of several files (`applyPlan`, cli/plan.ts) stages every one before
 * it renames any.
 */

import { chmodSync, lstatSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeFileAtomic } from "../../src/cli/atomic-write.js";
import { applyPlan, plan } from "../../src/cli/plan.js";
import { captureCommands } from "../helpers/engine/cli.js";
import { read, testProject } from "../helpers/fs/test-project.js";

const cli = captureCommands();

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

	it("makes the folders on the way to a file that is not there yet", async () => {
		const root = testProject();
		await writeFileAtomic(join(root, "missing/out.css"), "x");
		expect(read(root, "missing/out.css")).toBe("x");
	});

	it("rethrows when a folder on the way cannot be made", async () => {
		const root = testProject({ missing: "a file where the folder goes\n" });
		await expect(writeFileAtomic(join(root, "missing/out.css"), "x")).rejects.toThrow(
			/couldn't be written/,
		);
	});
});

describe("a plan that writes several files", () => {
	// A folder that may not be written to, which neither Windows nor root honours.
	const unlocked = process.platform === "win32" || process.getuid?.() === 0;

	it.skipIf(unlocked)("writes none of them when one cannot be written", async () => {
		const root = testProject({ "a.css": "old\n" });
		mkdirSync(join(root, "locked"));
		chmodSync(join(root, "locked"), 0o555);
		const edit = (path: string) => ({ path: join(root, path), content: "new\n", said: [] });
		const writes = plan({ edits: [edit("a.css"), edit("locked/b.css")] });
		try {
			await expect(applyPlan(writes, cli.contextIn(root))).rejects.toThrow(
				/"[^"]*b\.css" couldn't be written/,
			);
		} finally {
			chmodSync(join(root, "locked"), 0o755);
		}
		expect(read(root, "a.css")).toBe("old\n");
		expect(readdirSync(root).sort()).toEqual(["a.css", "locked"]);
	});
});
