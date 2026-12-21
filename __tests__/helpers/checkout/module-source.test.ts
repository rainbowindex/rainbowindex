import { describe, expect, it } from "vitest";
import {
	callsOf,
	codeLines,
	commentsBlanked,
	declaredNamesOf,
	literalsOf,
	membersOf,
	projectionsOf,
} from "./module-source.js";

describe("commentsBlanked and codeLines", () => {
	it("blank every comment to spaces, lines kept, and leave strings alone", () => {
		const text = '/** "RI-1001" */\nconst a = "RI-1002"; // RI-1003\n';
		const blanked = commentsBlanked(text);
		expect(blanked.split("\n")).toHaveLength(text.split("\n").length);
		expect(blanked).not.toMatch(/RI-1001|RI-1003/);
		expect(blanked).toContain('"RI-1002"');
	});

	it("list a checkout module's code lines, numbered as in the file", () => {
		const lines = codeLines("__tests__/helpers/checkout/module-source.ts");
		expect(lines.some(([, line]) => line.startsWith("/**") || line.startsWith("*"))).toBe(false);
		expect(lines.find(([, line]) => line.startsWith("import ts"))?.[0]).toBeGreaterThan(1);
	});
});

describe("literalsOf", () => {
	it("lists every string written, template pieces included, and none in a comment", () => {
		const text = ['// "no"', 'const a = "x";', "const b = `head$" + "{a}tail`;"].join("\n");
		expect(literalsOf(text)).toEqual([
			{ text: "x", line: 2 },
			{ text: "head", line: 3 },
			{ text: "tail", line: 3 },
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

describe("membersOf", () => {
	it("reads each link of a chain, optional ones included", () => {
		expect(membersOf("a.b.c;\nx?.y;").map(({ text }) => text)).toEqual(["a.b.c", "a.b", "x?.y"]);
	});
});

describe("projectionsOf", () => {
	it("reads what is taken off a call's result, by member or destructuring, awaited or not", () => {
		const text = [
			"const t = readTheme(css).theme;",
			"const { theme: renamed, codes } = await read(css);",
			"const { ...all } = f();",
			"const { a } = notACall;",
			"x.y.z;",
		].join("\n");
		expect(projectionsOf(text).map(({ callee, takes, line }) => ({ callee, takes, line }))).toEqual(
			[
				{ callee: "readTheme", takes: ["theme"], line: 1 },
				{ callee: "read", takes: ["theme", "codes"], line: 2 },
				{ callee: "f", takes: ["..."], line: 3 },
			],
		);
	});
});

describe("declaredNamesOf", () => {
	it("lists the module's own bindings, destructured ones included, and no parameter", () => {
		const text = "const { a, b: [c] } = o;\nfunction f(p) { let d; }\nclass K {}";
		expect(declaredNamesOf(text).map(({ name }) => name)).toEqual(["a", "c", "f", "d", "K"]);
	});
});
