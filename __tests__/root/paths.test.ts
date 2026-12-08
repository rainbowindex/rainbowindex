/**
 * Paths as text (src/paths.ts): `\` read as `/`, `.` and `..` resolved, and a
 * root no `..` climbs above.
 */

import { describe, expect, it } from "vitest";
import {
	ancestors,
	isAbsolutePath,
	nodeModulesFolders,
	normalizePath,
	normalizeSegments,
} from "../../src/paths.js";

describe("normalizePath", () => {
	it("resolves `.` and `..`, collapses separators, and reads `\\` as `/`", () => {
		expect(normalizePath("a/./b//c/../d")).toBe("a/b/d");
		expect(normalizePath("a\\b\\..\\c")).toBe("a/c");
		expect(normalizePath("a/..")).toBe(".");
	});

	it("keeps a relative path's climb, and stops one at a root", () => {
		expect(normalizePath("../a/../../b")).toBe("../../b");
		expect(normalizePath("/a/../../b")).toBe("/b");
		expect(normalizePath("C:\\a\\..\\..\\b")).toBe("C:/b");
		expect(normalizePath("//server/share/../x")).toBe("//server/share/x");
	});
});

describe("normalizeSegments", () => {
	it("leads with `..` exactly when a relative path climbs out of where it starts", () => {
		expect(normalizeSegments("a/../../b".split("/"), "")).toEqual(["..", "b"]);
		expect(normalizeSegments("a/b/../c".split("/"), "")).toEqual(["a", "c"]);
		expect(normalizeSegments("../x".split("/"), "/")).toEqual(["x"]);
	});

	it("leaves a segment's `\\` alone, for a reader whose `\\` is no separator", () => {
		expect(normalizeSegments(["app", "\\[slug\\]", ".", "page"], "")).toEqual([
			"app",
			"\\[slug\\]",
			"page",
		]);
	});
});

describe("isAbsolutePath", () => {
	it("starts at a root, `/`, a drive or a UNC share, with `\\` read as `/`", () => {
		for (const rooted of ["/a", "C:/a", "C:", "C:\\a", "//server/share/a", "\\\\server\\share"]) {
			expect(isAbsolutePath(rooted), rooted).toBe(true);
		}
		for (const relative of ["a/b", "./a", "C:a"]) {
			expect(isAbsolutePath(relative), relative).toBe(false);
		}
	});
});

describe("ancestors", () => {
	it("climbs from a folder to its root, nearest first", () => {
		expect([...ancestors("/a/b/")]).toEqual(["/a/b", "/a", "/"]);
		expect([...ancestors("C:\\a")]).toEqual(["C:/a", "C:/"]);
		expect([...ancestors("a/./b")]).toEqual(["a/b", "a", "."]);
	});
});

describe("nodeModulesFolders", () => {
	it("looks in each folder up to the root, but in none that is a node_modules itself", () => {
		expect([...nodeModulesFolders("/p/node_modules/pkg")]).toEqual([
			"/p/node_modules/pkg/node_modules",
			"/p/node_modules",
			"/node_modules",
		]);
		expect([...nodeModulesFolders("app")]).toEqual(["app/node_modules", "node_modules"]);
	});
});
