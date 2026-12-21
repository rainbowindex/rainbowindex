/**
 * `readImports` (js/imports.ts) — the static imports of a module, which
 * the CLI reads before it adds one to an app's entry or its Vite config. It is
 * written on the JavaScript walkers, so an `import` in a comment or a string
 * is none.
 */

import { describe, expect, test } from "vitest";
import { readImports } from "../../src/js/imports.js";
import { rows } from "../helpers/kit/rows.js";

describe("readImports", () => {
	/** Each statement as the text it spans, with its specifier. */
	const statements = (source: string) =>
		readImports(source).map(({ specifier, start, end }) => [specifier, source.slice(start, end)]);

	test("reads every form of the statement, a `;` on its line included", () => {
		const source = [
			'import a from "a";',
			"import { b, c as d } from 'b'",
			'import * as e from "e"; f();',
			'import "./side.css";',
			'import g, { h } from "g";',
			'import type { I } from "i";',
		].join("\n");
		expect(statements(source)).toEqual([
			["a", 'import a from "a";'],
			["b", "import { b, c as d } from 'b'"],
			["e", 'import * as e from "e";'],
			["./side.css", 'import "./side.css";'],
			["g", 'import g, { h } from "g";'],
			["i", 'import type { I } from "i";'],
		]);
	});

	test("ends a statement written over several lines at its `from`", () => {
		const source = 'import {\n\tdefineConfig,\n} from "vite";\nexport default 1;\n';
		expect(statements(source)).toEqual([["vite", source.slice(0, source.indexOf(";") + 1)]]);
	});

	test("reads an import in neither a comment nor a string", () => {
		expect(
			statements(
				'/* import a from "a"; */\n// import b from "b"\nconst c = "import d from \'d\'";\nimport e from "e";',
			).map(([specifier]) => specifier),
		).toEqual(["e"]);
	});

	test("reads `import(…)`, `import.meta` and a property named `import` as no statement", () => {
		expect(
			readImports('const a = import("a");\nimport.meta.url;\nx.import("b");\n{ import: 1 }'),
		).toEqual([]);
	});

	test("takes import attributes into the statement", () => {
		expect(statements('import data from "./d.json" with { type: "json" };')).toEqual([
			["./d.json", 'import data from "./d.json" with { type: "json" };'],
		]);
	});

	test("reads a minified statement, one after a byte-order mark, and a binding named `from`", () => {
		expect(statements('import{a}from"a";import"b"').map(([specifier]) => specifier)).toEqual([
			"a",
			"b",
		]);
		expect(statements('\ufeffimport a from "a";').map(([specifier]) => specifier)).toEqual(["a"]);
		expect(statements('import from from "f";')).toEqual([["f", 'import from from "f";']]);
	});

	test("reads a statement whose tokens a no-break space separates", () => {
		expect(statements('import\u00A0a\u00A0from\u00A0"a";')).toEqual([
			["a", 'import\u00A0a\u00A0from\u00A0"a";'],
		]);
	});

	test("reads no statement whose specifier never closes", () => {
		expect(readImports('import a from "a')).toEqual([]);
		expect(readImports("import")).toEqual([]);
	});
	test("reads the clause as written, its `from` left out", () => {
		expect(
			readImports('import a, { b } from "x";\nimport "y";\nimport from from "z";').map(
				({ clause }) => clause,
			),
		).toEqual(["a, { b }", "", "from"]);
	});

	test("reads statements no `;` separates, and one with a comment in its clause", () => {
		expect(
			statements('import a from "a"\nimport /* b */ b from "b"\nimport { c /* } */ } from "c"'),
		).toEqual([
			["a", 'import a from "a"'],
			["b", 'import /* b */ b from "b"'],
			["c", 'import { c /* } */ } from "c"'],
		]);
	});

	test("reads attributes on the next line, but no `;` there", () => {
		expect(statements('import d from "./d.json"\n\twith { type: "json" }\n;')).toEqual([
			["./d.json", 'import d from "./d.json"\n\twith { type: "json" }'],
		]);
	});

	describe("reads no `;` on the line after a comment that ends the line of", () => {
		rows(
			{
				"the specifier": 'import a from "a"',
				"the attributes": 'import a from "a" with { type: "json" }',
			},
			(_name, statement) => {
				expect(statements(`${statement} // note\n;["b"].forEach(f)`)).toEqual([["a", statement]]);
			},
		);
	});

	test("reads a `;` after a block comment on its line", () => {
		const statement = 'import a from "a" /* two\nlines */;';
		expect(statements(`${statement}\nf()`)).toEqual([["a", statement]]);
	});
});
