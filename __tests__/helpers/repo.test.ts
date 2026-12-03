import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	callsOf,
	importsOf,
	linksOf,
	REPO_ROOT,
	readRepoFile,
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

describe("linksOf", () => {
	const page = [
		"# Title",
		"See [the CLI](cli.md#options) and ![logo](./logo.svg).",
		'<a href="https://example.com">x</a> [up](../README.md)',
	].join("\n");

	it("lists each `[label](target)` with its line, in page order", () => {
		expect(linksOf(page).map(({ target, line }) => ({ target, line }))).toEqual([
			{ target: "cli.md#options", line: 2 },
			{ target: "./logo.svg", line: 2 },
			{ target: "../README.md", line: 3 },
		]);
	});

	it("adds HTML hrefs when asked", () => {
		expect(linksOf(page, { hrefs: true }).map((link) => link.target)).toEqual([
			"cli.md#options",
			"./logo.svg",
			"https://example.com",
			"../README.md",
		]);
	});
});

describe("importsOf", () => {
	const names = (text: string, name?: string) =>
		importsOf(text, name).map(({ specifier, names: read, reexport }) => ({
			specifier,
			read: read === "*" ? "*" : read.map((n) => (n.typeOnly ? `type ${n.name}` : n.name)),
			reexport,
		}));

	it("reads each binding by the module's own name for it", () => {
		expect(
			names(
				'import a, { b as c, type d } from "./x.js";\nimport type { e } from "./y.js";\nimport "./z.js";',
			),
		).toEqual([
			{ specifier: "./x.js", read: ["default", "b", "type d"], reexport: false },
			{ specifier: "./y.js", read: ["type e"], reexport: false },
			{ specifier: "./z.js", read: [], reexport: false },
		]);
	});

	it("reads a namespace by what it is read for, and whole once it goes anywhere else", () => {
		expect(names('import * as ns from "./x.js";\nns.a(); type T = ns.B; ns.a;')[0].read).toEqual([
			"a",
			"type B",
		]);
		expect(names('import * as ns from "./x.js";\nuse(ns);')[0].read).toBe("*");
		// A property that only shares the alias's spelling is no use of it.
		expect(
			names('import * as ns from "./x.js";\nconst o = { ns: 1 }; o.ns; ns.a;')[0].read,
		).toEqual(["a"]);
	});

	it("reads a dynamic import by what it is destructured into or read as", () => {
		const read = (text: string) => names(text)[0].read;
		expect(read('const { a, b: c } = await import("./x.js");')).toEqual(["a", "b"]);
		expect(read('const m = await import("./x.js"); m.a();')).toEqual(["a"]);
		expect(read('(await import("./x.js")).a;')).toEqual(["a"]);
		expect(read('await import("./x.js");')).toEqual([]);
		expect(read('load(import("./x.js"));')).toBe("*");
	});

	it("says which statements pass names on, `export { … }` of an import included", () => {
		expect(
			names(
				'export { a } from "./x.js";\nexport * from "./y.js";\nimport { b } from "./z.js";\nimport { c } from "./w.js";\nexport { b };',
			),
		).toEqual([
			{ specifier: "./x.js", read: ["a"], reexport: true },
			{ specifier: "./y.js", read: "*", reexport: true },
			{ specifier: "./z.js", read: ["b"], reexport: true },
			{ specifier: "./w.js", read: ["c"], reexport: false },
		]);
	});

	it("reads an import type, a plain `.mjs` module, and no import quoted in a comment", () => {
		expect(names('type T = import("./x.js").A.B;')).toEqual([
			{ specifier: "./x.js", read: ["type A"], reexport: false },
		]);
		expect(names('// import { a } from "./x.js";\nimport { b } from "./y.mjs";', "m.mjs")).toEqual([
			{ specifier: "./y.mjs", read: ["b"], reexport: false },
		]);
	});
});

describe("callsOf", () => {
	it("lists every call with its callee and argument code, and none in a comment", () => {
		const text =
			'// vi.spyOn(console, "warn")\nconst spy = vi.spyOn(console, "warn");\nf(a, /* x */ b);';
		expect(callsOf(text)).toEqual([
			{ callee: "vi.spyOn", args: ["console", '"warn"'], line: 2 },
			{ callee: "f", args: ["a", "b"], line: 3 },
		]);
	});
});
