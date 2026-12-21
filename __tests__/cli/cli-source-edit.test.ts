/**
 * How the CLI adds a statement to a file, reads and spells the file an import
 * names, and holds a path to the project — the policies every writing command
 * shares (src/cli/source-edit.ts, src/cli/paths.ts).
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importedFiles, insideProject, toImportPath } from "../../src/cli/paths.js";
import { insertFirst, insertImportStatement } from "../../src/cli/source-edit.js";
import { readProjectConfig } from "../../src/project/config.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";

describe("inserting first", () => {
	it("keeps a byte-order mark and @charset ahead of a statement that goes first", () => {
		expect(insertFirst('﻿@charset "utf-8";\n.x { color: red; }\n', '@import "a";')).toBe(
			'﻿@charset "utf-8";\n@import "a";\n\n.x { color: red; }\n',
		);
	});

	it("writes only the statement into a stylesheet that holds nothing else", () => {
		expect(insertFirst("   \n", '@import "a";')).toBe('@import "a";\n');
		expect(insertFirst('﻿@charset "utf-8";\n', '@import "a";')).toBe(
			'﻿@charset "utf-8";\n@import "a";\n',
		);
	});

	it("goes first, before a blank line, in a file with nothing to go after", () => {
		expect(insertFirst(".x { color: red; }\n", '@import "a";')).toBe(
			'@import "a";\n\n.x { color: red; }\n',
		);
		// Ahead of the imports too: what goes first activates what they read.
		expect(insertFirst('@import "b";\n.x { color: red; }\n', '@import "a";')).toBe(
			'@import "a";\n\n@import "b";\n.x { color: red; }\n',
		);
		expect(insertImportStatement("createRoot();\n", 'import "./index.css";')).toBe(
			'import "./index.css";\n\ncreateRoot();\n',
		);
	});

	it("goes after the last import when there is one, whatever precedes the file", () => {
		expect(
			insertImportStatement('﻿import a from "a";\ncreateRoot();\n', 'import "./index.css";'),
		).toBe('﻿import a from "a";\nimport "./index.css";\ncreateRoot();\n');
	});

	// The last import was found by a pattern over lines, which matched only the
	// first line of a statement written over several, and matched in comments.
	it("goes after the line a multi-line import ends on", () => {
		expect(
			insertImportStatement(
				'import {\n\tdefineConfig,\n} from "vite";\n\nexport default defineConfig({});\n',
				'import rainbowindex from "rainbowindex/vite";',
			),
		).toBe(
			'import {\n\tdefineConfig,\n} from "vite";\nimport rainbowindex from "rainbowindex/vite";\n\nexport default defineConfig({});\n',
		);
	});

	it("reads an import in a comment as none", () => {
		expect(
			insertImportStatement(
				'import a from "a";\n/*\nimport b from "b";\n*/\ncreateRoot();\n',
				'import "./index.css";',
			),
		).toBe(
			'import a from "a";\nimport "./index.css";\n/*\nimport b from "b";\n*/\ncreateRoot();\n',
		);
		expect(
			insertImportStatement('// import a from "a";\ncreateRoot();\n', 'import "./x.css";'),
		).toBe('import "./x.css";\n\n// import a from "a";\ncreateRoot();\n');
	});
});

describe("the file an import names", () => {
	/** The file a module at `from` names with `import "<specifier>"`, or `null` for none. */
	const importedFile = (specifier: string, from: string, root: string) =>
		importedFiles(`import "${specifier}";`, from, root)[0];

	const root = join("/", "app");
	const from = join(root, "src", "main.ts");

	// Read as the engine reads a specifier (project/specifiers.ts): a query or a
	// fragment names the same file, `/…` is from the project's root, and a bare
	// one is a package's — a dot-folder too, which no bundler reads as relative.
	it.each([
		["./button.css", join(root, "src", "button.css")],
		["./button.css?inline", join(root, "src", "button.css")],
		["./button.css#top", join(root, "src", "button.css")],
		["../styles/button.css", join(root, "styles", "button.css")],
		["/src/button.css", join(root, "src", "button.css")],
		[".storybook/button.css", null],
		["pkg/button.css", null],
		["https://cdn.example/button.css", null],
	])("reads %s as %s", (specifier, file) => {
		expect(importedFile(specifier, from, root)).toBe(file);
	});

	it.each([
		[join(root, "src"), join(root, "src", "index.css"), "./index.css"],
		[join(root, "src"), join(root, "styles", "x.css"), "../styles/x.css"],
		[root, join(root, ".storybook", "x.css"), "./.storybook/x.css"],
		[join(root, "src"), join(root, "src", "..x", "y.css"), "./..x/y.css"],
	])("spells the import of %s's %s as %s, never bare", (fromDir, file, specifier) => {
		expect(toImportPath(fromDir, file)).toBe(specifier);
		expect(importedFile(specifier, join(fromDir, "entry.css"), root)).toBe(file);
	});
});

describe("insideProject", () => {
	const cwd = join("/", "app");

	it("resolves a path inside the project", () => {
		expect(insideProject(cwd, "src/index.css", "output path")).toBe(join(cwd, "src/index.css"));
		expect(insideProject(cwd, ".", "components folder")).toBe(cwd);
	});

	it.each(["../out.css", "/elsewhere/out.css", "src/../../out.css"])(
		"refuses %s, naming the setting rather than the flag",
		(path) => {
			expect(() => insideProject(cwd, path, "output path")).toThrow(
				throwsDiagnostic(
					"RI-1622",
					`The output path "${path}" resolves outside the project. Use a path inside it.`,
				),
			);
		},
	);

	// A flag's path is read by `node:path` from the folder the command runs in,
	// and rainbowindex.json's as text from the project root (project/config.ts).
	// Two readers, one rule: they gave `src/../ui.css` and `..ui.css` opposite answers.
	it.each([
		["src/ui.css", true],
		["ui.css", true],
		["src/../ui.css", true],
		["..ui.css", true],
		["../ui.css", false],
		["src/../../ui.css", false],
	])("answers %s as rainbowindex.json's reader does", (path, inside) => {
		const byFlag = () => insideProject(cwd, path, "stylesheet path");
		const byConfig = readProjectConfig(
			JSON.stringify({ css: path }),
			join(cwd, "rainbowindex.json"),
		);
		if (inside) {
			expect(byFlag()).toBe(join(cwd, path));
			expect(byConfig.config?.css).toBe(path);
		} else {
			expect(byFlag).toThrow(throwsDiagnostic("RI-1622", /resolves outside the project/));
			expect(byConfig.problem?.message).toMatch(/`css` leaves the project/);
		}
	});
});
