import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	publishedNames,
	REPO_ROOT,
	readRepoFile,
	readRepoJSON,
	readRepoYAML,
	repoFiles,
	repoPath,
	sourceFiles,
} from "./repo.js";

describe("REPO_ROOT", () => {
	it("is the engine checkout, with no trailing separator", () => {
		expect(JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).name).toBe(
			"rainbowindex",
		);
		expect(REPO_ROOT.endsWith("/")).toBe(false);
	});
});

describe("repoPath and readRepoFile", () => {
	it("read a file by its path from the root", () => {
		expect(readRepoFile("package.json")).toBe(
			readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
		);
	});

	it.each(["../outside.txt", "/etc/hosts"])("refuse %j, which leaves the checkout", (rel) => {
		expect(() => repoPath(rel)).toThrow(/keeps to the checkout/);
	});
});

describe("readRepoJSON and readRepoYAML", () => {
	it("read a file of the checkout as the data it holds", () => {
		expect(readRepoJSON<{ name: string }>("package.json").name).toBe("rainbowindex");
		expect(readRepoYAML<{ packages: string[] }>("pnpm-workspace.yaml").packages).toContain(".");
	});
});

describe("repoFiles", () => {
	it("lists matches as root-relative `/` paths, sorted, wherever the walk starts", () => {
		const docs = repoFiles("*.md", { under: "docs" });
		expect(docs).toContain("docs/diagnostics.md");
		expect(docs).toEqual([...docs].sort());
		expect(docs.every((path) => existsSync(repoPath(path)))).toBe(true);
	});

	it("leaves out dependencies, build output and the generated sets", () => {
		const all = repoFiles(["**/package.json"]);
		expect(all).toContain("package.json");
		expect(all.some((path) => /(^|\/)(node_modules|dist)\//.test(path))).toBe(false);
		expect(all.some((path) => path.startsWith("bench/fixtures/"))).toBe(false);
	});

	it("includes dot files", () => {
		expect(repoFiles(".gitattributes")).toEqual([".gitattributes"]);
	});
});

describe("sourceFiles", () => {
	it("is every module under src/", () => {
		expect(sourceFiles()).toContain("src/diagnostics.ts");
		expect(sourceFiles().every((path) => path.startsWith("src/") && path.endsWith(".ts"))).toBe(
			true,
		);
	});
});

describe("publishedNames", () => {
	it("is what public-api.txt records a subpath as publishing, values and types", () => {
		const names = publishedNames(".");
		expect(names.has("createCompiler")).toBe(true);
		expect(publishedNames("./no-such-subpath").size).toBe(0);
	});
});
