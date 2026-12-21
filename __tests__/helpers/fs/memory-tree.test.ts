import { describe, expect, it } from "vitest";
import { lookUpImport } from "../../../src/project/resolver.js";
import { memoryTree } from "./memory-tree.js";

const FILES = {
	"/p/src/index.css": '@import "./tokens.css";\n',
	"/p/src/tokens.css": "@color { a: 0.1 10; }\n",
	"/p/src/ui/card.css": ".card {}\n",
	"/p/node_modules/kit/index.css": ".kit {}\n",
	"/p/README.md": "# p\n",
};

describe("memoryTree", () => {
	it("reads a file, and nothing for one that is not there, counting every read", () => {
		const tree = memoryTree(FILES);
		expect(tree.readText("/p/src/tokens.css")).toBe(FILES["/p/src/tokens.css"]);
		expect(tree.readFile("/p/gone.css")).toBeUndefined();
		expect(tree.reads).toEqual(["/p/src/tokens.css", "/p/gone.css"]);
	});

	it("throws for a file it is told cannot be read", () => {
		const tree = memoryTree(FILES, { unreadable: ["/p/src/tokens.css"] });
		expect(() => tree.readText("/p/src/tokens.css")).toThrow(/EACCES/);
	});

	it("lists every stylesheet under a root, and counts the listings", () => {
		const tree = memoryTree(FILES);
		expect([...tree.list("/p/src")]).toEqual([
			"/p/src/index.css",
			"/p/src/tokens.css",
			"/p/src/ui/card.css",
		]);
		expect(tree.listed()).toBe(1);
	});

	it("lists a folder's own entries, files and folders apart, logging each folder listed", () => {
		const tree = memoryTree(FILES);
		expect(tree.listFolder("/p/src")).toEqual([
			{ name: "index.css", path: "/p/src/index.css", folder: false },
			{ name: "tokens.css", path: "/p/src/tokens.css", folder: false },
			{ name: "ui", path: "/p/src/ui", folder: true },
		]);
		tree.listFolder("/p/src/ui");
		expect(tree.folders).toEqual(["/p/src", "/p/src/ui"]);
	});

	it("hands a host's files over as a host with open documents does: read and listed whole", () => {
		const tree = memoryTree(FILES);
		expect(Object.keys(tree.hostFiles).sort()).toEqual(["list", "readText"]);
		expect(tree.hostFiles.readText("/p/src/tokens.css")).toBe(FILES["/p/src/tokens.css"]);
		expect([...tree.hostFiles.list("/p/src/ui")]).toEqual(["/p/src/ui/card.css"]);
		expect(tree.reads).toEqual(["/p/src/tokens.css"]);
		expect(tree.listed()).toBe(1);
	});

	it("resolves a relative import from its importer, and a bare one under the root's packages", () => {
		const tree = memoryTree(FILES, { root: "/p" });
		expect(tree.resolve("./tokens.css", "/p/src/index.css")).toEqual({
			path: "/p/src/tokens.css",
			content: FILES["/p/src/tokens.css"],
		});
		expect(tree.resolve("kit/index.css", "/p/src/index.css")?.path).toBe(
			"/p/node_modules/kit/index.css",
		);
		expect(lookUpImport(tree.resolve, "./gone.css", "/p/src/index.css")).toEqual({
			reason: "missing",
		});
		expect(tree.asked).toEqual([
			{ specifier: "./tokens.css", from: "/p/src/index.css" },
			{ specifier: "kit/index.css", from: "/p/src/index.css" },
			{ specifier: "./gone.css", from: "/p/src/index.css" },
		]);
	});

	it("resolves a /-rooted import from the root, as Vite does", () => {
		const tree = memoryTree(FILES, { root: "/p" });
		expect(tree.resolve("/src/tokens.css", "/p/src/ui/card.css")?.path).toBe("/p/src/tokens.css");
		expect(tree.resolve("/site.css", "/p/src/index.css")).toBeNull();
	});

	it("stamps a file once written, and again on each write", () => {
		const tree = memoryTree(FILES);
		expect(tree.stamp("/p/src/tokens.css")).toBe(1);
		tree.write("/p/src/tokens.css", "");
		expect(tree.stamp("/p/src/tokens.css")).toBe(2);
		expect(tree.stamp("/p/new.css")).toBeUndefined();
	});
});
