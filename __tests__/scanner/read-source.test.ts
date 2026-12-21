/**
 * A source read outside the cached scan holds to the scan's limits: what it
 * cannot read is RI-1403, and what is over the size limit is RI-1405, never
 * read, as a build skips it.
 */

import { describe, expect, it } from "vitest";
import { MAX_FILE_SIZE, readSource } from "../../src/scanner/read-source.js";
import { readSourceFiles } from "../../src/scanner/sources.js";
import { codesOf, hearing } from "../helpers/kit/diagnostics.js";
import { testProject } from "../helpers/fs/test-project.js";

describe("a source read outside the cached scan", () => {
	it("is its text when it can be read", async () => {
		const root = testProject({ "src/App.tsx": '<a className="p-4" />' });
		const { value, codes } = await hearing((report) => readSource(`${root}/src/App.tsx`, report));
		expect(value).toBe('<a className="p-4" />');
		expect(codes).toEqual([]);
	});

	it("is skipped with RI-1403 when it cannot be read", async () => {
		const root = testProject({});
		const { value, codes } = await hearing((report) => readSource(`${root}/gone.tsx`, report));
		expect(value).toBeNull();
		expect(codes).toEqual(["RI-1403"]);
	});

	it("is skipped with RI-1405 when it is over the scan's size limit, as a build skips it", async () => {
		const root = testProject({ "src/Huge.tsx": "x".repeat(MAX_FILE_SIZE + 1) });
		const [read] = await readSourceFiles(["src/**/*.tsx"], root, { excludes: "none" });
		expect(read.content).toBeNull();
		expect(codesOf(read.found)).toEqual(["RI-1405"]);
	});
});
