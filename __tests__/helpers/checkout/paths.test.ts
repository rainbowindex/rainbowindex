import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { pathUnder, posixRelative } from "./paths.js";

const ROOT = resolve("/project");

describe("pathUnder", () => {
	it("answers a path under the root, absolute", () => {
		expect(pathUnder(ROOT, "src/a.css")).toBe(join(ROOT, "src", "a.css"));
		expect(pathUnder(ROOT, "src/../b.css")).toBe(join(ROOT, "b.css"));
	});

	it("refuses an absolute path, and one that climbs out", () => {
		expect(pathUnder(ROOT, join(ROOT, "a.css"))).toBeNull();
		expect(pathUnder(ROOT, "..")).toBeNull();
		expect(pathUnder(ROOT, "../other/a.css")).toBeNull();
		expect(pathUnder(ROOT, "src/../../a.css")).toBeNull();
	});

	it("is the root itself only when the root is allowed", () => {
		expect(pathUnder(ROOT, ".")).toBeNull();
		expect(pathUnder(ROOT, "")).toBeNull();
		expect(pathUnder(ROOT, ".", { allowRoot: true })).toBe(ROOT);
	});

	it("does not take a name that starts with two dots for a climb", () => {
		expect(pathUnder(ROOT, "..hidden/a.css")).toBe(join(ROOT, "..hidden", "a.css"));
	});
});

describe("posixRelative", () => {
	it("is `/`-separated", () => {
		expect(posixRelative(ROOT, join(ROOT, "a", "b.css"))).toBe("a/b.css");
	});
});
