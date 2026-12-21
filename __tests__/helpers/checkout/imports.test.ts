import { describe, expect, it } from "vitest";
import { importsOf } from "./imports.js";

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
